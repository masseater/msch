import { baseName, parent } from "@r_masseater/quinvaro/path";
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
import { parse } from "vite-plus";

import { RENOVATE_PRESET, RENOVATE_PRESET_SETTINGS } from "#/config/index.ts";
import { renovatePresetOf } from "#/package/index.ts";
import { positionOf } from "#/text-position.ts";
import { KeySchema, childrenOf, keyName } from "#/workspace/index.ts";

/** @hime5 msch.renovate-settings.renovate-file */
const RENOVATE_DIRS = new Set(["", ".github", ".gitlab"]);

/** @hime5 msch.renovate-settings.renovate-names */
const RENOVATE_NAMES = new Set([
  "renovate.json",
  "renovate.json5",
  ".renovaterc",
  ".renovaterc.json",
  ".renovaterc.json5",
]);

const isRenovateFile = (name: string): boolean =>
  RENOVATE_DIRS.has(parent(name)) && RENOVATE_NAMES.has(baseName(name));

const decodeAstKey = Schema.decodeUnknownOption(KeySchema);

/** @hime5 msch.renovate-settings.automerge-rule */
const AUTOMERGE_RULE: RuleName = "renovate-platform-automerge";

/** @hime5 msch.renovate-settings.cap-rule */
const CAP_RULE: RuleName = "renovate-version-cap";

/** @hime5 msch.renovate-settings.preset-rule */
const PRESET_RULE: RuleName = "renovate-msch-preset";

/** @hime5 msch.renovate-settings.override-rule */
const OVERRIDE_RULE: RuleName = "renovate-preset-override";

/** @hime5 msch.renovate-settings.package-rules */
const PACKAGE_RULES = "packageRules";

/** @hime5 msch.renovate-settings.open-keys */
const OPEN_KEYS: readonly string[] = ["$schema", "description", "extends", PACKAGE_RULES];

/** @hime5 msch.renovate-settings.repository-choices */
const REPOSITORY_CHOICES: readonly string[] = ["automerge", "enabled", "allowedVersions"];

/** @hime5 msch.renovate-settings.adopter */
const ADOPTER = "@r_masseater/vite-plus-adopt";

/** @hime5 msch.renovate-settings.default-file */
const DEFAULT_FILE = "renovate.json";

/** @hime5 msch.renovate-settings.start */
const START = 0;

/** @hime5 msch.renovate-settings.read-concurrency */
const READ_CONCURRENCY = 16;

/** @hime5 msch.renovate-settings.automerge-message */
const AUTOMERGE_MESSAGE =
  "sets `platformAutomerge: false`. Keep the platform's automerge on so passing updates merge without waiting for the next Renovate run.";

/** @hime5 msch.renovate-settings.cap-message */
const CAP_MESSAGE =
  "caps a dependency below a version with `allowedVersions`. A cap holds the dependency on an old version, which is a downgrade that never ends: fix what breaks on the new version instead.";

/** @hime5 msch.renovate-settings.preset-message */
const PRESET_MESSAGE = `does not extend \`${RENOVATE_PRESET}\`, so Renovate writes ranges that the \`version-range\` check rejects. Add it to \`extends\`.`;

/** @hime5 msch.renovate-settings.missing-message */
const MISSING_MESSAGE = `is missing, so Renovate does not run msch's preset \`${RENOVATE_PRESET}\` and dependencies stay on old versions. Add a Renovate config that extends it.`;

const adopterMessage = (preset: string): string =>
  `does not extend \`${preset}\` after \`${RENOVATE_PRESET}\`, so Renovate never updates the commits and versions in the skills and tools sections of vite.config.ts, and the package groups it waits for go out apart. Add it to \`extends\` after msch's preset.`;

/** @hime5 msch.renovate-settings.settings */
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

/** @hime5 msch.renovate-settings.preset-rules */
const PRESET_RULES = pipe(listOf(RENOVATE_PRESET_SETTINGS[PACKAGE_RULES]), Arr.map(sectionOf));

/** @hime5 msch.renovate-settings.preset-keys */
const PRESET_KEYS: ReadonlySet<string> = new Set(
  pipe([RENOVATE_PRESET_SETTINGS, ...PRESET_RULES], Arr.flatMap(Rec.keys), Arr.filter(isSetting)),
);

/** @hime5 msch.renovate-settings.override */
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

/** @hime5 msch.renovate-settings.presets */
const Presets = Schema.Unknown.pipe(Schema.Array, Schema.optional);

/** @hime5 msch.renovate-settings.extends */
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

const offsetOf = (start: unknown): number => {
  if (typeof start === "number") {
    return Math.max(START, start - "(".length);
  }
  return START;
};

const isAutomergeFalse = (name: Option.Option<string>, value: unknown): boolean =>
  Option.exists(name, (prop) => prop === "platformAutomerge") &&
  Predicate.isReadonlyObject(value) &&
  value["type"] === "Literal" &&
  value["value"] === false;

const isAllowedVersionsCap = (name: Option.Option<string>, value: unknown): boolean =>
  Option.exists(name, (prop) => prop === "allowedVersions") &&
  Predicate.isReadonlyObject(value) &&
  value["type"] === "Literal" &&
  typeof value["value"] === "string" &&
  Str.includes("<")(value["value"]);

const propertyOffsetsIn = Effect.fn("propertyOffsetsIn")(function* propertyOffsetsIn(
  file: string,
  source: string,
) {
  const parsed = yield* Effect.promise(() => parse(`${file}.ts`, `(${source})`, { lang: "ts" }));
  const automergeOffsets: number[] = [];
  const capOffsets: number[] = [];
  const visit = (node: unknown): void => {
    if (Predicate.isReadonlyObject(node) && node["type"] === "Property") {
      const { key, value, start } = node;
      const name = pipe(decodeAstKey(key), Option.map(keyName));
      const offset = offsetOf(start);
      if (isAutomergeFalse(name, value)) {
        automergeOffsets.push(offset);
      }
      if (isAllowedVersionsCap(name, value)) {
        capOffsets.push(offset);
      }
    }
    for (const child of childrenOf(node)) {
      visit(child);
    }
  };
  visit(parsed.program);
  return { automergeOffsets, capOffsets };
});

const problemsIn = Effect.fn("renovateProblemsIn")(function* problemsIn(
  adopter: Option.Option<string>,
  file: string,
  source: string,
) {
  const at = positionOf(source);
  const { automergeOffsets, capOffsets } = yield* propertyOffsetsIn(file, source);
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
    ...pipe(
      automergeOffsets,
      Arr.map((offset): Problem => ({
        file,
        ...at(offset),
        rule: AUTOMERGE_RULE,
        message: AUTOMERGE_MESSAGE,
      })),
    ),
    ...pipe(
      capOffsets,
      Arr.map((offset): Problem => ({
        file,
        ...at(offset),
        rule: CAP_RULE,
        message: CAP_MESSAGE,
      })),
    ),
    ...pipe(
      presetsMissing(source, adopter),
      Arr.map((message): Problem => ({ file, ...at(START), rule: PRESET_RULE, message })),
    ),
  ];
});

/** @internal */
export const checkRenovateSettings = Effect.fn("checkRenovateSettings")(
  function* checkRenovateSettings(root: string) {
    const files = yield* RepositoryFiles;
    const listed = yield* files.listedFiles(root);
    const adopter = yield* renovatePresetOf(ADOPTER, import.meta.url);
    const configs = pipe(listed, Arr.filter(isRenovateFile));
    if (Arr.isReadonlyArrayEmpty(configs)) {
      const file = files.join(root, DEFAULT_FILE);
      return [{ file, ...positionOf("")(START), rule: PRESET_RULE, message: MISSING_MESSAGE }];
    }
    const found = yield* Effect.forEach(
      configs,
      (name) => {
        const file = files.join(root, name);
        return files.readFile(file).pipe(
          Effect.flatMap(
            Option.match({
              onNone: () => Effect.succeed<readonly Problem[]>([]),
              onSome: (source) => problemsIn(adopter, file, source),
            }),
          ),
        );
      },
      { concurrency: READ_CONCURRENCY },
    );
    return Arr.flatten(found);
  },
);
