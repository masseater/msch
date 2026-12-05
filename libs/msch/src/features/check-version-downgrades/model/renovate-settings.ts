import {
  Array as Arr,
  Effect,
  Option,
  Predicate,
  Record as Rec,
  Schema,
  String as Str,
  pipe,
} from "effect";

import { renovatePresetOf } from "#/entities/package/index.ts";
import { RENOVATE_PRESET, RENOVATE_PRESET_SETTINGS } from "#/shared/config/index.ts";
import type { Problem, RuleName } from "#/shared/lib/problem.ts";
import { RepositoryFiles } from "#/shared/lib/repository-files.ts";
import { positionOf } from "#/shared/lib/text-position.ts";

const RENOVATE_FILE = /^(?:\.github\/|\.gitlab\/)?(?:renovate\.json5?|\.renovaterc(?:\.json5?)?)$/u;
const AUTOMERGE_OFF = /["']?platformAutomerge["']?\s*:\s*false/gu;
const VERSION_CAP = /["']?allowedVersions["']?\s*:\s*["'](?<range>[^"']*<[^"']*)["']/gu;
const AUTOMERGE_RULE: RuleName = "renovate-platform-automerge";
const CAP_RULE: RuleName = "renovate-version-cap";
const PRESET_RULE: RuleName = "renovate-msch-preset";
const OVERRIDE_RULE: RuleName = "renovate-preset-override";
const PACKAGE_RULES = "packageRules";
const OPEN_KEYS: readonly string[] = ["$schema", "description", "extends", PACKAGE_RULES];
const REPOSITORY_CHOICES: readonly string[] = ["automerge", "enabled", "allowedVersions"];
const ADOPTER = "@r_masseater/vite-plus-adopt";
const DEFAULT_FILE = "renovate.json";
const START = 0;
const READ_CONCURRENCY = 16;
const AUTOMERGE_MESSAGE =
  "sets `platformAutomerge: false`. Keep the platform's automerge on so passing updates merge without waiting for the next Renovate run.";
const CAP_MESSAGE =
  "caps a dependency below a version with `allowedVersions`. A cap holds the dependency on an old version, which is a downgrade that never ends: fix what breaks on the new version instead.";

const PRESET_MESSAGE = `does not extend \`${RENOVATE_PRESET}\`, so Renovate writes ranges that the \`version-range\` check rejects. Add it to \`extends\`.`;
const MISSING_MESSAGE = `is missing, so Renovate does not run msch's preset \`${RENOVATE_PRESET}\` and dependencies stay on old versions. Add a Renovate config that extends it.`;
const adopterMessage = (preset: string): string =>
  `does not extend \`${preset}\` after \`${RENOVATE_PRESET}\`, so Renovate never updates the commits and versions in the skills and tools sections of vite.config.ts, and the package groups it waits for go out apart. Add it to \`extends\` after msch's preset.`;

const Settings = Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown));
const decodeSettings = Schema.decodeUnknownOption(Settings);

const sectionOf = (value: unknown): Readonly<Record<string, unknown>> =>
  pipe(
    Option.some(value),
    Option.filter(Predicate.isReadonlyObject),
    Option.filter((found) => !Arr.isArray(found)),
    Option.getOrElse((): Readonly<Record<string, unknown>> => ({})),
  );

const listOf = (value: unknown): readonly unknown[] =>
  pipe(
    Option.some(value),
    Option.filter((found): found is readonly unknown[] => Arr.isArray(found)),
    Option.getOrElse((): readonly unknown[] => []),
  );

const isSetting = (key: string): boolean =>
  !Arr.contains(OPEN_KEYS, key) &&
  !Arr.contains(REPOSITORY_CHOICES, key) &&
  !Str.startsWith("match")(key);

const PRESET_RULES = pipe(listOf(RENOVATE_PRESET_SETTINGS[PACKAGE_RULES]), Arr.map(sectionOf));

const PRESET_KEYS: ReadonlySet<string> = new Set(
  pipe([RENOVATE_PRESET_SETTINGS, ...PRESET_RULES], Arr.flatMap(Rec.keys), Arr.filter(isSetting)),
);

interface Override {
  readonly key: string;
  readonly message: string;
}

const setOver =
  (where: string) =>
  (key: string): Override => ({
    key,
    message: `sets \`${key}\`${where}, which msch's preset \`${RENOVATE_PRESET}\` sets, so the preset's value no longer applies. Remove it, or change the preset in msch when its value is wrong.`,
  });

const overridesIn = (settings: Readonly<Record<string, unknown>>): readonly Override[] => [
  ...pipe(
    Rec.keys(settings),
    Arr.filter((key) => PRESET_KEYS.has(key)),
    Arr.map(setOver("")),
  ),
  ...Arr.filter(
    [
      {
        key: "enabled",
        message: "sets `enabled: false`, so Renovate updates nothing and msch's preset never runs.",
      },
    ],
    () => settings["enabled"] === false,
  ),
  ...Arr.filter(
    [
      {
        key: "ignorePresets",
        message: `lists \`${RENOVATE_PRESET}\` in \`ignorePresets\`, so Renovate does not apply msch's preset. Remove it.`,
      },
    ],
    () => Arr.contains(listOf(settings["ignorePresets"]), RENOVATE_PRESET),
  ),
  ...pipe(
    listOf(settings[PACKAGE_RULES]),
    Arr.map(sectionOf),
    Arr.flatMap((rule) => [
      ...pipe(
        Rec.keys(rule),
        Arr.filter((key) => PRESET_KEYS.has(key)),
        Arr.map(setOver(" in a package rule")),
      ),
      ...Arr.filter(
        [
          {
            key: "automerge",
            message:
              "sets `automerge: true` in a package rule, which can turn automerge back on for the msch group that msch's preset keeps out of automerge. Set automerge at the top level instead, where msch's package rules still apply after it.",
          },
        ],
        () => rule["automerge"] === true,
      ),
    ]),
  ),
];

const Presets = Schema.Unknown.pipe(Schema.Array, Schema.optional);
const Extends = Schema.fromJsonString(Schema.Struct({ extends: Presets }));
const decodeExtends = Schema.decodeUnknownOption(Extends);

const quotedOffset =
  (source: string) =>
  (preset: string): Option.Option<number> =>
    Str.indexOf(`"${preset}"`)(source);

const extendedAt = (source: string): ((preset: string) => Option.Option<number>) =>
  pipe(
    decodeExtends(source),
    Option.match({
      onNone: () => quotedOffset(source),
      onSome:
        ({ extends: presets = [] }) =>
        (preset: string) =>
          Arr.findFirstIndex(presets, (entry) => entry === preset),
    }),
  );

const presetsMissing = (source: string, adopter: Option.Option<string>): readonly string[] => {
  const at = extendedAt(source);
  const own = at(RENOVATE_PRESET);
  return [
    ...Arr.filter([PRESET_MESSAGE], () => Option.isNone(own)),
    ...pipe(
      Option.toArray(adopter),
      Arr.filter((preset) =>
        pipe(
          at(preset),
          Option.match({
            onNone: () => true,
            onSome: (index) => Option.exists(own, (ownIndex) => index < ownIndex),
          }),
        ),
      ),
      Arr.map(adopterMessage),
    ),
  ];
};

const offsetsOf = (pattern: RegExp, source: string): readonly number[] =>
  pipe(
    Arr.fromIterable(Str.matchAll(pattern)(source)),
    Arr.flatMap((match) => Option.toArray(Option.fromUndefinedOr(match.index))),
  );

const problemsIn =
  (adopter: Option.Option<string>) =>
  (file: string, source: string): readonly Problem[] => {
    const at = positionOf(source);
    const found = (pattern: RegExp, rule: RuleName, message: string): readonly Problem[] =>
      pipe(
        offsetsOf(pattern, source),
        Arr.map((offset): Problem => ({ file, ...at(offset), rule, message })),
      );
    const overrides = pipe(
      decodeSettings(source),
      Option.map(overridesIn),
      Option.getOrElse((): readonly Override[] => []),
      Arr.map(({ key, message }): Problem => ({
        file,
        ...at(
          pipe(
            source,
            Str.indexOf(`"${key}"`),
            Option.getOrElse(() => START),
          ),
        ),
        rule: OVERRIDE_RULE,
        message,
      })),
    );
    return [
      ...overrides,
      ...found(AUTOMERGE_OFF, AUTOMERGE_RULE, AUTOMERGE_MESSAGE),
      ...found(VERSION_CAP, CAP_RULE, CAP_MESSAGE),
      ...pipe(
        presetsMissing(source, adopter),
        Arr.map((message): Problem => ({ file, ...at(START), rule: PRESET_RULE, message })),
      ),
    ];
  };

/** @internal */
export const checkRenovateSettings = Effect.fn("checkRenovateSettings")(
  function* checkRenovateSettings(root: string) {
    const files = yield* RepositoryFiles;
    const listed = yield* files.listedFiles(root);
    const adopter = yield* renovatePresetOf(ADOPTER, import.meta.url);
    const configs = pipe(
      listed,
      Arr.filter((name) => RENOVATE_FILE.test(name)),
    );
    if (Arr.isReadonlyArrayEmpty(configs)) {
      const file = files.join(root, DEFAULT_FILE);
      return [{ file, ...positionOf("")(START), rule: PRESET_RULE, message: MISSING_MESSAGE }];
    }
    const found = yield* Effect.forEach(
      configs,
      (name) => {
        const file = files.join(root, name);
        return files.readFile(file).pipe(
          Effect.map(
            Option.match({
              onNone: () => [],
              onSome: (source) => problemsIn(adopter)(file, source),
            }),
          ),
        );
      },
      { concurrency: READ_CONCURRENCY },
    );
    return Arr.flatten(found);
  },
);
