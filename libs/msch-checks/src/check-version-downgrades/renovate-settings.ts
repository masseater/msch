import { RENOVATE_PRESET } from "@r_masseater/msch-vocabulary";
import { positionOf } from "@r_masseater/msch-workspace/text-position";
import {
  decodeKey as decodeAstKey,
  childrenOf,
  keyName,
} from "@r_masseater/msch-workspace/workspace";
import { baseName, parent } from "@r_masseater/quinvaro";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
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

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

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
const REPOSITORY_CHOICES: readonly string[] = [
  "automerge",
  "enabled",
  "allowedVersions",
  "registryUrls",
];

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

const presetKeysFrom = (presetSettings: Readonly<Record<string, unknown>>): ReadonlySet<string> => {
  const presetRules = pipe(listOf(presetSettings[PACKAGE_RULES]), Arr.map(sectionOf));
  return new Set(
    pipe([presetSettings, ...presetRules], Arr.flatMap(Rec.keys), Arr.filter(isSetting)),
  );
};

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

const overridesIn =
  (presetKeys: ReadonlySet<string>) =>
  (settings: Readonly<Record<string, unknown>>): readonly Override[] => [
    ...pipe(
      Rec.keys(settings),
      Arr.filter((key) => presetKeys.has(key)),
      Arr.map(setOver("")),
    ),
    ...Arr.filter(
      [
        {
          key: "enabled",
          message:
            "sets `enabled: false`, so Renovate updates nothing and msch's preset never runs.",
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
          Arr.filter((key) => presetKeys.has(key)),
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

const extendsPreset = (source: string): boolean =>
  pipe(
    decodeExtends(source),
    Option.match({
      onNone: () => Str.includes(`"${RENOVATE_PRESET}"`)(source),
      onSome: ({ extends: presets = [] }) => Arr.contains(presets, RENOVATE_PRESET),
    }),
  );

const offsetOf = (start: unknown): number => {
  if (Predicate.isNumber(start)) {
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
  Predicate.isString(value["value"]) &&
  Str.includes("<")(value["value"]);

const propertyOffsetsIn = Effect.fn(function* propertyOffsetsIn(file: string, source: string) {
  const parsed = yield* Effect.promise(() =>
    parse(`${file}.ts`, `(\n${source}\n)`, { lang: "ts" }),
  );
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

const problemsIn = Effect.fn(function* problemsIn(
  file: string,
  source: string,
  presetKeys: ReadonlySet<string>,
) {
  const at = positionOf(source);
  const { automergeOffsets, capOffsets } = yield* propertyOffsetsIn(file, source);
  const overrides = pipe(
    decodeSettings(source),
    Option.map(overridesIn(presetKeys)),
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
      Arr.filter([PRESET_MESSAGE], () => !extendsPreset(source)),
      Arr.map((message): Problem => ({ file, ...at(START), rule: PRESET_RULE, message })),
    ),
  ];
});

/** @internal */
export const checkRenovateSettings = Effect.fn(function* checkRenovateSettings(
  root: string,
  presetSettings: Readonly<Record<string, unknown>>,
) {
  const files = yield* RepositoryFiles;
  const listed = yield* files.listedFiles(root);
  const configs = pipe(listed, Arr.filter(isRenovateFile));
  if (Arr.isReadonlyArrayEmpty(configs)) {
    const file = files.join(root, DEFAULT_FILE);
    return [{ file, ...positionOf("")(START), rule: PRESET_RULE, message: MISSING_MESSAGE }];
  }
  const presetKeys = presetKeysFrom(presetSettings);
  const found = yield* Effect.forEach(
    configs,
    (name) => {
      const file = files.join(root, name);
      return files.readFile(file).pipe(
        Effect.flatMap(
          Option.match({
            onNone: () => Effect.succeed<readonly Problem[]>([]),
            onSome: (source) => problemsIn(file, source, presetKeys),
          }),
        ),
      );
    },
    { concurrency: READ_CONCURRENCY },
  );
  return Arr.flatten(found);
});
