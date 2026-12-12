import { layer } from "@effect/vitest";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";
import { expect } from "vite-plus/test";

import { RENOVATE_PRESET } from "#/config/index.ts";
import { renovatePresetOf } from "#/package/index.ts";

import { checkRenovateSettings } from "./renovate-settings.ts";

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

/** @hime5 msch.renovate-settings.test.adopter-preset */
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

/** @hime5 msch.renovate-settings.test.accepts-preset */
const acceptsPreset = Effect.gen(function* acceptsPreset() {
  const ADOPTER_PRESET = yield* adopterPreset;
  const found = yield* presetFindings({
    "renovate.json": extending(["config:recommended", RENOVATE_PRESET, ADOPTER_PRESET]),
  });

  expect(found).toStrictEqual([]);
});

/** @hime5 msch.renovate-settings.test.flags-unused */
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
    [expect.stringContaining("renovate.json renovate-msch-preset is missing")],
    [
      expect.stringContaining("renovate.json renovate-msch-preset does not extend `github>"),
      expect.stringContaining("vite-plus-adopt/renovate` after"),
    ],
    [expect.stringContaining("vite-plus-adopt/renovate` after")],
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

layer(fixtureLayer)("renovate settings", (it) => {
  it.effect(
    "flags a Renovate config that sets what msch's preset sets or turns the preset off",
    () => flagsPresetOverrides,
  );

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
