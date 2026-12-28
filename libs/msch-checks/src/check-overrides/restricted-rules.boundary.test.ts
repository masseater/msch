import { layer } from "@effect/vitest";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkRestrictedRules } from "./restricted-rules.ts";

/** @hime5 msch.test.restricted-rules.restricted-prefix */
const RESTRICTED = "no-restricted";

/** @hime5 msch.test.restricted-rules.imports-rule */
const IMPORTS = `${RESTRICTED}-imports`;

/** @hime5 msch.test.restricted-rules.properties-rule */
const PROPERTIES = `${RESTRICTED}-properties`;

/** @hime5 msch.test.restricted-rules.syntax-rule */
const SYNTAX = `${RESTRICTED}-syntax`;

/** @hime5 msch.test.restricted-rules.globals-rule */
const GLOBALS = `${RESTRICTED}-globals`;

/** @hime5 msch.test.restricted-rules.exports-rule */
const EXPORTS = `${RESTRICTED}-exports`;

const findingsFor = Effect.fn(function* findingsFor(files: Readonly<Record<string, string>>) {
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith(files);
  const problems = yield* checkRestrictedRules(root);
  return pipe(
    sortProblems(problems),
    Arr.map(
      (problem) =>
        `${repositoryFiles.relative(root, problem.file)}:${String(problem.line)} ${problem.rule}`,
    ),
  );
});

/** @hime5 msch.test.restricted-rules.flags-unnamed-restrictions */
const flagsUnnamedRestrictions = Effect.gen(function* flagsUnnamedRestrictions() {
  const findings = yield* findingsFor({
    "vite.config.ts": `export default {\n  lint: { rules: { "eslint/${IMPORTS}": ["error", {}] } },\n};\n`,
    "apps/web/lint.config.ts": `export const rules = {\n  "${PROPERTIES}": "off",\n  "typescript/${IMPORTS}": "error",\n};\n`,
    ".oxlintrc.json": `{ "rules": { "${IMPORTS}": "error" } }\n`,
    "libs/preset/src/preset.ts": `export const rules = {\n  "eslint-js/${SYNTAX}": ["error", { selector: "X", message: "m" }],\n  "${GLOBALS}": ["error", "fetch"],\n  "eslint/${EXPORTS}": "error",\n};\n`,
  });

  expect(findings).toStrictEqual([
    ".oxlintrc.json:1 unnamed-restriction",
    "apps/web/lint.config.ts:2 unnamed-restriction",
    "apps/web/lint.config.ts:3 unnamed-restriction",
    "libs/preset/src/preset.ts:2 unnamed-restriction",
    "libs/preset/src/preset.ts:3 unnamed-restriction",
    "libs/preset/src/preset.ts:4 unnamed-restriction",
    "vite.config.ts:2 unnamed-restriction",
  ]);
});

/** @hime5 msch.test.restricted-rules.flags-other-config-formats */
const flagsOtherConfigFormats = Effect.gen(function* flagsOtherConfigFormats() {
  const findings = yield* findingsFor({
    ".oxlintrc.jsonc": `{\n  /* rules */\n  "rules": { "${GLOBALS}": "error" }\n}\n`,
    "config/lint.yaml": `rules:\n  eslint/${EXPORTS}: error\n`,
    "scripts/lint.sh": `#!/bin/sh\noxlint --deny=eslint/${IMPORTS} .\n`,
  });

  expect(findings).toStrictEqual([
    ".oxlintrc.jsonc:3 unnamed-restriction",
    "config/lint.yaml:2 unnamed-restriction",
    "scripts/lint.sh:2 unnamed-restriction",
  ]);
});

/** @hime5 msch.test.restricted-rules.allows-named-rules */
const allowsNamedRules = Effect.gen(function* allowsNamedRules() {
  const findings = yield* findingsFor({
    "vite.config.ts": `export default {\n  lint: { rules: { "msch-lint/traced-effect-run": "error", "msch-lint/worker-logpush": "error" } },\n};\n`,
    "docs/lint.md": `The rules ${IMPORTS} and ${SYNTAX} are not used.\n`,
  });

  expect(findings).toStrictEqual([]);
});

layer(fixtureLayer)("checkRestrictedRules", (it) => {
  it.effect(
    "flags every unnamed restriction rule, syntax and globals included, under any plugin prefix",
    () => flagsUnnamedRestrictions,
  );

  it.effect("reads JSONC, YAML and shell scripts as well", () => flagsOtherConfigFormats);

  it.effect("allows named rules and prose", () => allowsNamedRules);
});
