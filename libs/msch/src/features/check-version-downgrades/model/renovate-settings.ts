import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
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

import { RENOVATE_PRESET, RENOVATE_PRESET_SETTINGS } from "#/shared/config/index.ts";
import { positionOf } from "#/shared/lib/text-position.ts";
import { renovatePresetOf } from "#/shared/package/index.ts";

/** @hime5 msch.renovate-settings.renovate-file Recognizes the files Renovate reads its settings from. */
const RENOVATE_FILE = /^(?:\.github\/|\.gitlab\/)?(?:renovate\.json5?|\.renovaterc(?:\.json5?)?)$/u;

/** @hime5 msch.renovate-settings.automerge-off Finds a setting that turns off the platform's automerge. */
const AUTOMERGE_OFF = /["']?platformAutomerge["']?\s*:\s*false/gu;

/** @hime5 msch.renovate-settings.version-cap Finds an allowedVersions range that holds a dependency below a version. */
const VERSION_CAP = /["']?allowedVersions["']?\s*:\s*["'](?<range>[^"']*<[^"']*)["']/gu;

/** @hime5 msch.renovate-settings.automerge-rule Rule that flags turning off the platform's automerge. */
const AUTOMERGE_RULE: RuleName = "renovate-platform-automerge";

/** @hime5 msch.renovate-settings.cap-rule Rule that flags holding a dependency below a version. */
const CAP_RULE: RuleName = "renovate-version-cap";

/** @hime5 msch.renovate-settings.preset-rule Rule that flags a Renovate config which does not extend msch's preset. */
const PRESET_RULE: RuleName = "renovate-msch-preset";

/** @hime5 msch.renovate-settings.override-rule Rule that flags a Renovate setting which replaces a value msch's preset sets. */
const OVERRIDE_RULE: RuleName = "renovate-preset-override";

/** @hime5 msch.renovate-settings.package-rules Renovate setting that holds per-package rules. */
const PACKAGE_RULES = "packageRules";

/** @hime5 msch.renovate-settings.open-keys Settings a repository may always write, because they describe or extend rather than override. */
const OPEN_KEYS: readonly string[] = ["$schema", "description", "extends", PACKAGE_RULES];

/** @hime5 msch.renovate-settings.repository-choices Settings a repository may choose for itself even when the preset sets them. */
const REPOSITORY_CHOICES: readonly string[] = ["automerge", "enabled", "allowedVersions"];

/** @hime5 msch.renovate-settings.adopter Package whose Renovate preset keeps the commits and versions in vite.config.ts up to date. */
const ADOPTER = "@r_masseater/vite-plus-adopt";

/** @hime5 msch.renovate-settings.default-file Renovate config file that a missing-config finding points at. */
const DEFAULT_FILE = "renovate.json";

/** @hime5 msch.renovate-settings.start Offset of a finding placed at the start of a file. */
const START = 0;

/** @hime5 msch.renovate-settings.read-concurrency How many Renovate config files are read at once. */
const READ_CONCURRENCY = 16;

/** @hime5 msch.renovate-settings.automerge-message Explains that passing updates should merge on their own instead of waiting for the next run. */
const AUTOMERGE_MESSAGE =
  "sets `platformAutomerge: false`. Keep the platform's automerge on so passing updates merge without waiting for the next Renovate run.";

/** @hime5 msch.renovate-settings.cap-message Explains that a version cap is a downgrade that never ends. */
const CAP_MESSAGE =
  "caps a dependency below a version with `allowedVersions`. A cap holds the dependency on an old version, which is a downgrade that never ends: fix what breaks on the new version instead.";

/** @hime5 msch.renovate-settings.preset-message Explains that without msch's preset Renovate writes ranges the version-range check rejects. */
const PRESET_MESSAGE = `does not extend \`${RENOVATE_PRESET}\`, so Renovate writes ranges that the \`version-range\` check rejects. Add it to \`extends\`.`;

/** @hime5 msch.renovate-settings.missing-message Explains that without a Renovate config dependencies stay on old versions. */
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

/** @hime5 msch.renovate-settings.preset-rules Package rules of msch's own preset, as settings objects. */
const PRESET_RULES = pipe(listOf(RENOVATE_PRESET_SETTINGS[PACKAGE_RULES]), Arr.map(sectionOf));

/** @hime5 msch.renovate-settings.preset-keys Behavior settings that msch's preset already decides, which a repository must not override. */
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
