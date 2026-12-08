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

/**
 * Recognizes the files Renovate reads its settings from.
 * @hime5 msch.renovate-settings.renovate-file
 */
const RENOVATE_FILE = /^(?:\.github\/|\.gitlab\/)?(?:renovate\.json5?|\.renovaterc(?:\.json5?)?)$/u;

/**
 * Finds a setting that turns off the platform's automerge.
 * @hime5 msch.renovate-settings.automerge-off
 */
const AUTOMERGE_OFF = /["']?platformAutomerge["']?\s*:\s*false/gu;

/**
 * Finds an allowedVersions range that holds a dependency below a version.
 * @hime5 msch.renovate-settings.version-cap
 */
const VERSION_CAP = /["']?allowedVersions["']?\s*:\s*["'](?<range>[^"']*<[^"']*)["']/gu;

/**
 * Rule that flags turning off the platform's automerge.
 * @hime5 msch.renovate-settings.automerge-rule
 */
const AUTOMERGE_RULE: RuleName = "renovate-platform-automerge";

/**
 * Rule that flags holding a dependency below a version.
 * @hime5 msch.renovate-settings.cap-rule
 */
const CAP_RULE: RuleName = "renovate-version-cap";

/**
 * Rule that flags a Renovate config which does not extend msch's preset.
 * @hime5 msch.renovate-settings.preset-rule
 */
const PRESET_RULE: RuleName = "renovate-msch-preset";

/**
 * Rule that flags a Renovate setting which replaces a value msch's preset sets.
 * @hime5 msch.renovate-settings.override-rule
 */
const OVERRIDE_RULE: RuleName = "renovate-preset-override";

/**
 * Renovate setting that holds per-package rules.
 * @hime5 msch.renovate-settings.package-rules
 */
const PACKAGE_RULES = "packageRules";

/**
 * Settings a repository may always write, because they describe or extend rather than override.
 * @hime5 msch.renovate-settings.open-keys
 */
const OPEN_KEYS: readonly string[] = ["$schema", "description", "extends", PACKAGE_RULES];

/**
 * Settings a repository may choose for itself even when the preset sets them.
 * @hime5 msch.renovate-settings.repository-choices
 */
const REPOSITORY_CHOICES: readonly string[] = ["automerge", "enabled", "allowedVersions"];

/**
 * Package whose Renovate preset keeps the commits and versions in vite.config.ts up to date.
 * @hime5 msch.renovate-settings.adopter
 */
const ADOPTER = "@r_masseater/vite-plus-adopt";

/**
 * Renovate config file that a missing-config finding points at.
 * @hime5 msch.renovate-settings.default-file
 */
const DEFAULT_FILE = "renovate.json";

/**
 * Offset of a finding placed at the start of a file.
 * @hime5 msch.renovate-settings.start
 */
const START = 0;

/**
 * How many Renovate config files are read at once.
 * @hime5 msch.renovate-settings.read-concurrency
 */
const READ_CONCURRENCY = 16;

/**
 * Explains that passing updates should merge on their own instead of waiting for the next run.
 * @hime5 msch.renovate-settings.automerge-message
 */
const AUTOMERGE_MESSAGE =
  "sets `platformAutomerge: false`. Keep the platform's automerge on so passing updates merge without waiting for the next Renovate run.";

/**
 * Explains that a version cap is a downgrade that never ends.
 * @hime5 msch.renovate-settings.cap-message
 */
const CAP_MESSAGE =
  "caps a dependency below a version with `allowedVersions`. A cap holds the dependency on an old version, which is a downgrade that never ends: fix what breaks on the new version instead.";

/**
 * Explains that without msch's preset Renovate writes ranges the version-range check rejects.
 * @hime5 msch.renovate-settings.preset-message
 */
const PRESET_MESSAGE = `does not extend \`${RENOVATE_PRESET}\`, so Renovate writes ranges that the \`version-range\` check rejects. Add it to \`extends\`.`;

/**
 * Explains that without a Renovate config dependencies stay on old versions.
 * @hime5 msch.renovate-settings.missing-message
 */
const MISSING_MESSAGE = `is missing, so Renovate does not run msch's preset \`${RENOVATE_PRESET}\` and dependencies stay on old versions. Add a Renovate config that extends it.`;

/**
 * Explains that without the adopter preset the versions in vite.config.ts never update and grouped
 * packages go out apart.
 */
const adopterMessage = (preset: string): string =>
  `does not extend \`${preset}\` after \`${RENOVATE_PRESET}\`, so Renovate never updates the commits and versions in the skills and tools sections of vite.config.ts, and the package groups it waits for go out apart. Add it to \`extends\` after msch's preset.`;

/** Shape of a Renovate config as a JSON object. */
const Settings = Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown));

/** Reads a Renovate config, if it is a JSON object. */
const decodeSettings = Schema.decodeUnknownOption(Settings);

/** Reads a value as a settings object, or an empty one when it is not. */
const sectionOf = (value: unknown): Readonly<Record<string, unknown>> =>
  pipe(
    Option.some(value),
    Option.filter(Predicate.isReadonlyObject),
    Option.filter((found) => !Arr.isArray(found)),
    Option.getOrElse((): Readonly<Record<string, unknown>> => ({})),
  );

/** Reads a value as a list, or an empty one when it is not. */
const listOf = (value: unknown): readonly unknown[] =>
  pipe(
    Option.some(value),
    Option.filter((found): found is readonly unknown[] => Arr.isArray(found)),
    Option.getOrElse((): readonly unknown[] => []),
  );

/** Tells whether a key changes behavior, rather than describing, extending or matching. */
const isSetting = (key: string): boolean =>
  !Arr.contains(OPEN_KEYS, key) &&
  !Arr.contains(REPOSITORY_CHOICES, key) &&
  !Str.startsWith("match")(key);

/**
 * Package rules of msch's own preset, as settings objects.
 * @hime5 msch.renovate-settings.preset-rules
 */
const PRESET_RULES = pipe(listOf(RENOVATE_PRESET_SETTINGS[PACKAGE_RULES]), Arr.map(sectionOf));

/**
 * Behavior settings that msch's preset already decides, which a repository must not override.
 * @hime5 msch.renovate-settings.preset-keys
 */
const PRESET_KEYS: ReadonlySet<string> = new Set(
  pipe([RENOVATE_PRESET_SETTINGS, ...PRESET_RULES], Arr.flatMap(Rec.keys), Arr.filter(isSetting)),
);

/**
 * A setting in a repository that replaces the preset's value, with the message that explains it.
 */
interface Override {
  readonly key: string;
  readonly message: string;
}

/** Builds the finding for one key that overrides the preset, naming where it is set. */
const setOver =
  (where: string) =>
  (key: string): Override => ({
    key,
    message: `sets \`${key}\`${where}, which msch's preset \`${RENOVATE_PRESET}\` sets, so the preset's value no longer applies. Remove it, or change the preset in msch when its value is wrong.`,
  });

/** Lists the settings of a config, top-level or in package rules, that override the preset. */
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

/** Shape of the extends list of a Renovate config. */
const Presets = Schema.Unknown.pipe(Schema.Array, Schema.optional);

/** Shape of a Renovate config read only for its extends list. */
const Extends = Schema.fromJsonString(Schema.Struct({ extends: Presets }));

/** Reads the extends list of a Renovate config. */
const decodeExtends = Schema.decodeUnknownOption(Extends);

/** Finds where a preset name is written in quotes, for configs that are not plain JSON. */
const quotedOffset =
  (source: string) =>
  (preset: string): Option.Option<number> =>
    Str.indexOf(`"${preset}"`)(source);

/** Finds the position of each preset in the extends list. */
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

/** Lists the messages for msch's preset and the adopter preset that are missing or out of order. */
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

/** Lists where a pattern matches in a source. */
const offsetsOf = (pattern: RegExp, source: string): readonly number[] =>
  pipe(
    Arr.fromIterable(Str.matchAll(pattern)(source)),
    Arr.flatMap((match) => Option.toArray(Option.fromUndefinedOr(match.index))),
  );

/** Reports every Renovate setting in one file that weakens msch's update policy. */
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

/**
 * Checks that Renovate configs extend msch's presets and do not weaken them.
 * @internal
 */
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
