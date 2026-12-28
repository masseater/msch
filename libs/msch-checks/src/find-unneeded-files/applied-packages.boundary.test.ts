import { layer } from "@effect/vitest";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { appliedPackageProblems, isApplied } from "./applied-packages.ts";

/** @hime5 msch.test.applied-packages.adopt */
const ADOPT = "@r_masseater/vpa";

/** @hime5 msch.test.applied-packages.rules */
const RULES = "@r_masseater/oxlint-typed-rules";

/** @hime5 msch.test.applied-packages.linter */
const LINTER = "@r_masseater/y8";

/** @hime5 msch.test.applied-packages.msch */
const MSCH = "@r_masseater/msch";

/** @hime5 msch.test.applied-packages.applied */
const APPLIED = [
  { name: ADOPT, bins: ["vpa"] },
  { name: RULES, bins: [] },
  { name: LINTER, bins: ["y8"] },
] as const;

const findingsFor = Effect.fn(function* findingsFor(files: Readonly<Record<string, string>>) {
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

/** @hime5 msch.test.applied-packages.flags-direct-use */
const flagsDirectUseBesideMsch = Effect.gen(function* flagsDirectUseBesideMsch() {
  const findings = yield* findingsFor({
    "package.json": `{\n  "name": "fixture",\n  "scripts": { "adopt": "vpa --all" },\n  "devDependencies": {\n    "${MSCH}": "catalog:",\n    "${ADOPT}": "catalog:"\n  }\n}\n`,
    "tsconfig.json": `{ "compilerOptions": { "plugins": [{ "allowedDuplicatedPackages": ["${ADOPT}"] }] } }\n`,
    ".github/workflows/ci.yml":
      "jobs:\n  a:\n    steps:\n      - run: vp exec vpa --all\n      - run: echo vpa-free\n---\njobs:\n  b:\n    steps:\n      - run: sh -ec 'vpa --all'\n",
    "scripts/tasks.ts": `export const TASK = "vp exec vpa --fix";\nexport const INTERPOLATED = (flag: string) => \`vp exec vpa \${flag}\`;\n`,
    "docs/use.md": `Run vpa from ${ADOPT}.\n`,
    "pnpm-workspace.yaml": `packages:\n  - libs/*\ncatalog:\n  "${ADOPT}": 0.6.0\n`,
    "vite.config.ts": `import fsd from "${ADOPT}/fsd";\nconst rules = "${RULES}";\nexport default { fsd, rules };\n`,
    ".vite-hooks/pre-commit":
      "vp exec vpa --staged\nsh -c $'vpa --check'\nsh -c -- 'vpa --check'\nsudo -u root sh -c 'vpa --check'\ntimeout 5 sh -c 'vpa --check'\nsh <<EOF\nvpa --check\nEOF\n",
    "README.md": `Install ${ADOPT}.\n`,
    "libs/tool/package.json": `{ "name": "tool", "dependencies": { "${ADOPT}": "catalog:" } }`,
    "libs/tool/src/main.ts": `import { runVpa } from "${ADOPT}";\nexport const run = runVpa;\n`,
    "libs/msch/package.json": `{ "name": "${MSCH}", "dependencies": { "${ADOPT}": "catalog:" } }`,
  });

  expect(findings).toStrictEqual([
    ".github/workflows/ci.yml:4 applied-package",
    ".github/workflows/ci.yml:10 applied-package",
    ".vite-hooks/pre-commit:1 applied-package",
    ".vite-hooks/pre-commit:2 applied-package",
    ".vite-hooks/pre-commit:3 applied-package",
    ".vite-hooks/pre-commit:4 applied-package",
    ".vite-hooks/pre-commit:5 applied-package",
    ".vite-hooks/pre-commit:7 applied-package",
    "package.json:3 applied-package",
    "package.json:6 applied-package",
    "scripts/tasks.ts:1 applied-package",
    "scripts/tasks.ts:2 applied-package",
    "vite.config.ts:1 applied-package",
    "vite.config.ts:2 applied-package",
  ]);
});

/** @hime5 msch.test.applied-packages.allows-own-rules */
const allowsOwnRules = Effect.gen(function* allowsOwnRules() {
  const findings = yield* findingsFor({
    "package.json": `{\n  "name": "fixture",\n  "devDependencies": {\n    "${MSCH}": "catalog:",\n    "${LINTER}": "catalog:"\n  }\n}\n`,
    "lint/no-todo.ts": `import { defineRule } from "${LINTER}";\nexport const noTodo = defineRule;\n`,
    ".vite-hooks/pre-commit": "vp exec y8\n",
  });

  expect(findings).toStrictEqual([".vite-hooks/pre-commit:1 applied-package"]);
});

/** @hime5 msch.test.applied-packages.passes-without-msch */
const passesWithoutMsch = Effect.gen(function* passesWithoutMsch() {
  const findings = yield* findingsFor({
    "package.json": `{ "name": "fixture", "devDependencies": { "${ADOPT}": "catalog:" } }`,
    "vite.config.ts": `import fsd from "${ADOPT}/fsd";\nexport default fsd;\n`,
  });

  expect(findings).toStrictEqual([]);
});

layer(fixtureLayer)("applied packages", (it) => {
  it.effect(
    "reports imports, configured names and commands of a package msch applies, not names listed as data",
    () => flagsDirectUseBesideMsch,
  );

  it.effect(
    "lets a repository list and import a linter to write its own rules, not run its command",
    () => allowsOwnRules,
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
