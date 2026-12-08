import { layer } from "@effect/vitest";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { appliedPackageProblems, isApplied } from "./applied-packages.ts";

/**
 * Package msch applies that ships a command, used directly in the fixture.
 * @hime5 msch.test.applied-packages.adopt
 */
const ADOPT = "@r_masseater/vite-plus-adopt";

/**
 * Package msch hands to the linter, without a command.
 * @hime5 msch.test.applied-packages.rules
 */
const RULES = "@r_masseater/oxlint-typed-rules";

/**
 * Package whose presence makes a direct use of an applied package redundant.
 * @hime5 msch.test.applied-packages.msch
 */
const MSCH = "@r_masseater/msch";

/**
 * Packages the fixture treats as applied by msch, with the commands they install.
 * @hime5 msch.test.applied-packages.applied
 */
const APPLIED = [
  { name: ADOPT, bins: ["vpa"] },
  { name: RULES, bins: [] },
] as const;

/**
 * Runs the applied package check on a fixture repository and lists each finding as file, line and
 * rule.
 */
const findingsFor = Effect.fn("findingsFor")(function* findingsFor(
  files: Readonly<Record<string, string>>,
) {
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith(files);
  const problems = yield* appliedPackageProblems(root, APPLIED);
  return pipe(
    sortProblems(problems),
    Arr.map(
      (problem) =>
        `${repositoryFiles.relative(root, problem.file)}:${String(problem.line)} ${problem.rule}`,
    ),
  );
});

/**
 * Checks that hooks, root manifests and config files using an applied package beside msch are
 * reported, while docs and other workspaces are not.
 * @hime5 msch.test.applied-packages.flags-direct-use
 */
const flagsDirectUseBesideMsch = Effect.gen(function* flagsDirectUseBesideMsch() {
  const findings = yield* findingsFor({
    "package.json": `{\n  "name": "fixture",\n  "devDependencies": {\n    "${MSCH}": "catalog:",\n    "${ADOPT}": "catalog:"\n  }\n}\n`,
    "pnpm-workspace.yaml": `packages:\n  - libs/*\ncatalog:\n  "${ADOPT}": 0.6.0\n`,
    "vite.config.ts": `import fsd from "${ADOPT}/fsd";\nconst rules = "${RULES}";\nexport default { fsd, rules };\n`,
    ".vite-hooks/pre-commit": "vp exec vpa --staged\n",
    "README.md": `Install ${ADOPT}.\n`,
    "libs/tool/package.json": `{ "name": "tool", "dependencies": { "${ADOPT}": "catalog:" } }`,
    "libs/tool/src/main.ts": `import { runVpa } from "${ADOPT}";\nexport const run = runVpa;\n`,
    "libs/msch/package.json": `{ "name": "${MSCH}", "dependencies": { "${ADOPT}": "catalog:" } }`,
  });

  expect(findings).toStrictEqual([
    ".vite-hooks/pre-commit:1 applied-package",
    "package.json:5 applied-package",
    "vite.config.ts:1 applied-package",
    "vite.config.ts:2 applied-package",
  ]);
});

/**
 * Checks that a repository without msch may use the applied packages directly.
 * @hime5 msch.test.applied-packages.passes-without-msch
 */
const passesWithoutMsch = Effect.gen(function* passesWithoutMsch() {
  const findings = yield* findingsFor({
    "package.json": `{ "name": "fixture", "devDependencies": { "${ADOPT}": "catalog:" } }`,
    "vite.config.ts": `import fsd from "${ADOPT}/fsd";\nexport default fsd;\n`,
  });

  expect(findings).toStrictEqual([]);
});

layer(fixtureLayer)("applied packages", (it) => {
  it.effect(
    "reports direct uses of a package msch applies in a workspace with msch",
    () => flagsDirectUseBesideMsch,
  );

  it.effect("leaves a workspace without msch alone", () => passesWithoutMsch);
});

layer(fixtureLayer)("applied package names", (it) => {
  it.effect("applies what msch runs or hands to a linter, not a library consumers import", () =>
    Effect.sync(() => {
      expect(isApplied({ name: "vpa", bins: ["vpa"], keywords: [] })).toBe(true);
      expect(isApplied({ name: "plugin", bins: [], keywords: ["oxlint-plugin"] })).toBe(true);
      expect(isApplied({ name: "rule", bins: [], keywords: ["textlint-rule"] })).toBe(true);
      expect(isApplied({ name: "tracing", bins: [], keywords: ["effect", "tracing"] })).toBe(false);
      expect(
        isApplied({
          name: "@r_masseater/agent-effect-plugins",
          bins: ["agent-effect-plugins"],
          keywords: [],
        }),
      ).toBe(false);
    }),
  );
});
