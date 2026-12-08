import { layer } from "@effect/vitest";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import {
  changedRepositoryWith,
  fixtureLayer,
  gitRepositoryWith,
} from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, ConfigProvider, Effect, Option, String as Str, pipe } from "effect";
import { expect } from "vite-plus/test";

import { RENOVATE_PRESET } from "#/shared/config/index.ts";
import { renovatePresetOf } from "#/shared/package/index.ts";

import { checkRenovateSettings } from "./renovate-settings.ts";
import { checkDowngrades } from "./version-downgrade.ts";

const lines = (text: readonly string[]): string => pipe([...text, ""], Arr.join("\n"));

/** @hime5 msch.version-downgrade.test.with-base Configuration that makes HEAD the base the change is compared with. */
const withBase = ConfigProvider.fromUnknown({ VPA_BASE: "HEAD" });

/** @hime5 msch.version-downgrade.test.flags-downgrades Case where a change lowers dependency versions, which the check reports. */
const flagsDowngrades = Effect.gen(function* flagsDowngrades() {
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* changedRepositoryWith(
    {
      "package.json": lines([
        "{",
        '  "dependencies": { "effect": "^4.1.2", "kept": "1.0.0" },',
        '  "engines": { "node": ">=26" },',
        '  "packageManager": "pnpm@12.20.0"',
        "}",
      ]),
      "pnpm-workspace.yaml": lines(["catalog:", "  semver: 7.8.6", "  raised: 1.0.0"]),
      "Cargo.toml": lines(["[dependencies]", 'serde = "1.0.220"']),
    },
    {
      "package.json": lines([
        "{",
        '  "dependencies": { "effect": "^4.0.0", "kept": "1.0.0", "added": "0.1.0" },',
        '  "engines": { "node": ">=24" },',
        '  "packageManager": "pnpm@12.20.0"',
        "}",
      ]),
      "pnpm-workspace.yaml": lines(["catalog:", "  semver: 7.7.0", "  raised: 2.0.0"]),
      "Cargo.toml": lines(["[dependencies]", 'serde = { version = "1.0.200" }']),
    },
  );
  const problems = yield* checkDowngrades(root).pipe(
    Effect.provideService(ConfigProvider.ConfigProvider, withBase),
  );

  expect(
    pipe(
      sortProblems(problems),
      Arr.map(
        (problem) =>
          `${repositoryFiles.relative(root, problem.file)}:${String(problem.line)} ${problem.rule}`,
      ),
    ),
  ).toStrictEqual([
    "Cargo.toml:2 version-downgrade",
    "package.json:2 version-downgrade",
    "package.json:3 version-downgrade",
    "pnpm-workspace.yaml:2 version-downgrade",
  ]);
});

/** @hime5 msch.version-downgrade.test.flags-renovate Case where renovate settings turn off automerge or similar safeguards. */
const flagsRenovateSettings = Effect.gen(function* flagsRenovateSettings() {
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith({
    "renovate.json": lines([
      "{",
      '  "platformAutomerge": false,',
      '  "packageRules": [',
      '    { "matchPackageNames": ["python"], "allowedVersions": "<3.15" },',
      '    { "matchPackageNames": ["node"], "allowedVersions": "/^24/" }',
      "  ]",
      "}",
    ]),
  });
  const problems = yield* checkRenovateSettings(root);

  expect(
    pipe(
      sortProblems(problems),
      Arr.map(
        (problem) =>
          `${repositoryFiles.relative(root, problem.file)}:${String(problem.line)} ${problem.rule}`,
      ),
    ),
  ).toStrictEqual([
    "renovate.json:1 renovate-msch-preset",
    "renovate.json:1 renovate-msch-preset",
    "renovate.json:2 renovate-platform-automerge",
    "renovate.json:4 renovate-version-cap",
  ]);
});

/** @hime5 msch.version-downgrade.test.adopter-preset Renovate preset that vite-plus-adopt ships, read from its installed package. */
const adopterPreset = renovatePresetOf("@r_masseater/vite-plus-adopt", import.meta.url).pipe(
  Effect.map(Option.getOrElse(() => "")),
);

const presetFindings = Effect.fn("presetFindings")(function* presetFindings(
  files: Readonly<Record<string, string>>,
) {
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith(files);
  const problems = yield* checkRenovateSettings(root);
  return pipe(
    problems,
    Arr.map(
      (problem) =>
        `${repositoryFiles.relative(root, problem.file)} ${problem.rule} ${problem.message}`,
    ),
  );
});

const extending = (presets: readonly string[]): string =>
  lines([
    "{",
    `  "extends": [${pipe(
      presets,
      Arr.map((preset) => `"${preset}"`),
      Arr.join(", "),
    )}]`,
    "}",
  ]);

/** @hime5 msch.version-downgrade.test.accepts-preset Case where renovate.json extends both required presets, so nothing is reported. */
const acceptsPreset = Effect.gen(function* acceptsPreset() {
  const ADOPTER_PRESET = yield* adopterPreset;
  const found = yield* presetFindings({
    "renovate.json": extending(["config:recommended", RENOVATE_PRESET, ADOPTER_PRESET]),
  });

  expect(found).toStrictEqual([]);
});

/** @hime5 msch.version-downgrade.test.flags-unused Case where the presets are missing or only mentioned instead of extended. */
const flagsUnusedPresets = Effect.gen(function* flagsUnusedPresets() {
  const ADOPTER_PRESET = yield* adopterPreset;
  const missing = yield* presetFindings({ "README.md": "x\n" });
  const mentioned = yield* presetFindings({
    "renovate.json": lines([
      "{",
      `  "description": "${RENOVATE_PRESET} ${ADOPTER_PRESET}",`,
      '  "extends": ["config:recommended"]',
      "}",
    ]),
  });
  const reversed = yield* presetFindings({
    "renovate.json": extending([ADOPTER_PRESET, RENOVATE_PRESET]),
  });

  expect([missing, mentioned, reversed]).toStrictEqual([
    [expect.stringMatching(/^renovate\.json renovate-msch-preset is missing/u)],
    [
      expect.stringMatching(/^renovate\.json renovate-msch-preset does not extend `github>/u),
      expect.stringMatching(/vite-plus-adopt\/renovate` after/u),
    ],
    [expect.stringMatching(/vite-plus-adopt\/renovate` after/u)],
  ]);
});

/** @hime5 msch.version-downgrade.test.quoted Index of the quoted rule name in a finding split at backticks. */
const QUOTED = 1;

const overrideRules = (found: readonly string[]): readonly string[] =>
  pipe(
    found,
    Arr.filter(Str.includes(" renovate-preset-override ")),
    Arr.map((line) =>
      pipe(
        line,
        Str.split("`"),
        Arr.get(QUOTED),
        Option.getOrElse(() => line),
      ),
    ),
  );

/** @hime5 msch.version-downgrade.test.flags-overrides Case where renovate.json overrides settings that the presets own. */
const flagsPresetOverrides = Effect.gen(function* flagsPresetOverrides() {
  const ADOPTER_PRESET = yield* adopterPreset;
  const overridden = yield* presetFindings({
    "renovate.json": lines([
      "{",
      `  "extends": ["${RENOVATE_PRESET}", "${ADOPTER_PRESET}"],`,
      '  "schedule": ["at any time"],',
      `  "ignorePresets": ["${RENOVATE_PRESET}"],`,
      '  "packageRules": [',
      '    { "matchPackageNames": ["effect"], "groupName": "effect", "rangeStrategy": "bump" },',
      '    { "matchPackageNames": ["*"], "automerge": true }',
      "  ]",
      "}",
    ]),
  });
  const turnedOff = yield* presetFindings({
    "renovate.json": lines([
      "{",
      `  "extends": ["${RENOVATE_PRESET}", "${ADOPTER_PRESET}"],`,
      '  "enabled": false',
      "}",
    ]),
  });
  const repositoryChoices = yield* presetFindings({
    "renovate.json": lines([
      "{",
      `  "extends": ["${RENOVATE_PRESET}", "${ADOPTER_PRESET}"],`,
      '  "automerge": true,',
      '  "automergeType": "branch",',
      '  "packageRules": [',
      '    { "matchPackageNames": ["*"], "automerge": false },',
      '    { "matchDepTypes": ["engines"], "enabled": false },',
      '    { "matchDepNames": ["typescript-wasm"], "followTag": "next" }',
      "  ]",
      "}",
    ]),
  });

  expect([overrideRules(overridden), overrideRules(turnedOff), repositoryChoices]).toStrictEqual([
    ["schedule", RENOVATE_PRESET, "groupName", "rangeStrategy", "automerge: true"],
    ["enabled: false"],
    [],
  ]);
});

layer(fixtureLayer)("version downgrade", (it) => {
  it.effect(
    "flags a Renovate config that sets what msch's preset sets or turns the preset off",
    () => flagsPresetOverrides,
  );

  it.effect("flags versions lower than the base commit's", () => flagsDowngrades);

  it.effect("flags Renovate caps and turned-off platform automerge", () => flagsRenovateSettings);

  it.effect(
    "accepts a Renovate config that extends both presets msch applies",
    () => acceptsPreset,
  );

  it.effect(
    "flags a Renovate config that is missing or does not extend the presets in order",
    () => flagsUnusedPresets,
  );
});
