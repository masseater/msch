import { layer } from "@effect/vitest";
import { checkRenovateSettings } from "@r_masseater/msch-checks/check-version-downgrades";
import { RENOVATE_PRESET } from "@r_masseater/msch-vocabulary";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";
import { expect } from "vite-plus/test";

import { RENOVATE_PRESET_SETTINGS } from "./config-self.ts";

const lines = (text: readonly string[]): string => pipe([...text, ""], Arr.join("\n"));
/** @hime5 msch.renovate-settings.test.flags-renovate */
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
  const problems = yield* checkRenovateSettings(root, RENOVATE_PRESET_SETTINGS);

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
    "renovate.json:2 renovate-platform-automerge",
    "renovate.json:4 renovate-version-cap",
  ]);
});

const presetFindings = Effect.fn(function* presetFindings(files: Readonly<Record<string, string>>) {
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith(files);
  const problems = yield* checkRenovateSettings(root, RENOVATE_PRESET_SETTINGS);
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

/** @hime5 msch.renovate-settings.test.accepts-preset */
const acceptsPreset = Effect.gen(function* acceptsPreset() {
  const found = yield* presetFindings({
    "renovate.json": extending(["config:recommended", RENOVATE_PRESET]),
  });

  expect(found).toStrictEqual([]);
});

/** @hime5 msch.renovate-settings.test.flags-unused */
const flagsUnusedPresets = Effect.gen(function* flagsUnusedPresets() {
  const missing = yield* presetFindings({ "README.md": "x\n" });
  const mentioned = yield* presetFindings({
    "renovate.json": lines([
      "{",
      `  "description": "${RENOVATE_PRESET}",`,
      '  "extends": ["config:recommended"]',
      "}",
    ]),
  });

  expect([missing, mentioned]).toStrictEqual([
    [expect.stringContaining("renovate.json renovate-msch-preset is missing")],
    [expect.stringContaining("renovate.json renovate-msch-preset does not extend `github>")],
  ]);
});

/** @hime5 msch.renovate-settings.test.quoted */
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

/** @hime5 msch.renovate-settings.test.flags-overrides */
const flagsPresetOverrides = Effect.gen(function* flagsPresetOverrides() {
  const overridden = yield* presetFindings({
    "renovate.json": lines([
      "{",
      `  "extends": ["${RENOVATE_PRESET}"],`,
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
      `  "extends": ["${RENOVATE_PRESET}"],`,
      '  "enabled": false',
      "}",
    ]),
  });
  const repositoryChoices = yield* presetFindings({
    "renovate.json": lines([
      "{",
      `  "extends": ["${RENOVATE_PRESET}"],`,
      '  "automerge": true,',
      '  "automergeType": "branch",',
      '  "packageRules": [',
      '    { "matchPackageNames": ["*"], "automerge": false },',
      '    { "matchDepTypes": ["engines"], "enabled": false },',
      '    { "matchDepNames": ["typescript-wasm"], "followTag": "next" },',
      '    { "matchDepNames": ["com.unity.**"], "registryUrls": ["https://packages.unity.com"] }',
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

layer(fixtureLayer)("renovate settings", (it) => {
  it.effect(
    "flags a Renovate config that sets what msch's preset sets or turns the preset off",
    () => flagsPresetOverrides,
  );

  it.effect("flags Renovate caps and turned-off platform automerge", () => flagsRenovateSettings);

  it.effect("accepts a Renovate config that extends the preset of msch", () => acceptsPreset);

  it.effect(
    "flags a Renovate config that is missing or does not extend the preset",
    () => flagsUnusedPresets,
  );
});
