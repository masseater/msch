import { layer } from "@effect/vitest";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkTypeExemptions } from "./type-exemptions.ts";

/**
 * Key that a rule option uses to exempt a type by name, kept apart so the fixtures do not trip the
 * check on this test file itself.
 * @hime5 msch.test.type-exemptions.from-key
 */
const FROM = "from";

/**
 * Runs the type exemption check on a fixture repository and lists each finding as its file, line
 * and rule.
 */
const findingsFor = Effect.fn("findingsFor")(function* findingsFor(
  files: Readonly<Record<string, string>>,
) {
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith(files);
  const problems = yield* checkTypeExemptions(root);
  return pipe(
    sortProblems(problems),
    Arr.map(
      (problem) =>
        `${repositoryFiles.relative(root, problem.file)}:${String(problem.line)} ${problem.rule}`,
    ),
  );
});

/**
 * Checks that an exemption of a type by name is reported in a TypeScript config, a workspace lint
 * config and an .oxlintrc.json alike.
 * @hime5 msch.test.type-exemptions.flags-types-exempted-by-name
 */
const flagsTypesExemptedByName = Effect.gen(function* flagsTypesExemptedByName() {
  const findings = yield* findingsFor({
    "vite.config.ts": `const NODE = { ${FROM}: "lib" as const, name: "Node" };\nexport default {\n  lint: { rules: { "typescript/no-floating-promises": ["error", { allowForKnownSafePromises: [{ ${FROM}: 'package', name: "Effect", package: "effect" }] }] } },\n};\n`,
    "apps/web/lint.config.ts": `export const allow = [\n  { ${FROM}: "file", name: ["Table"], path: "src/table.ts" },\n];\n`,
    ".oxlintrc.json": `{ "rules": { "typescript/only-throw-error": ["error", { "allow": [{ "${FROM}": "package", "name": "Failure", "package": "effect" }] }] } }\n`,
  });

  expect(findings).toStrictEqual([
    ".oxlintrc.json:1 named-type-exemption",
    "apps/web/lint.config.ts:2 named-type-exemption",
    "vite.config.ts:1 named-type-exemption",
    "vite.config.ts:3 named-type-exemption",
  ]);
});

/**
 * Checks that imports, Array.from and unrelated objects holding the same key are not reported as
 * exemptions.
 * @hime5 msch.test.type-exemptions.allows-other-uses-of-the-word
 */
const allowsOtherUsesOfTheWord = Effect.gen(function* allowsOtherUsesOfTheWord() {
  const findings = yield* findingsFor({
    "vite.config.ts": `import settings ${FROM} "package";\nexport const copied = Array.${FROM}(settings);\nexport const task = { ${FROM}: "dependencies", task: "build" };\n`,
    "src/move.ts": `export const move = { ${FROM}: "inbox", to: "archive" };\n`,
    "docs/lint.md": `Do not write { ${FROM}: "package" } in a rule option.\n`,
  });

  expect(findings).toStrictEqual([]);
});

layer(fixtureLayer)("checkTypeExemptions", (it) => {
  it.effect(
    "flags a type exempted from a lint rule by name in any config format",
    () => flagsTypesExemptedByName,
  );

  it.effect(
    "allows imports, Array.from and other objects with the key",
    () => allowsOtherUsesOfTheWord,
  );
});
