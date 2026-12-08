import { layer } from "@effect/vitest";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkReplacedTools } from "./replaced-tools.ts";

const findingsFor = Effect.fn("findingsFor")(function* findingsFor(
  files: Readonly<Record<string, string>>,
) {
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith(files);
  const problems = yield* checkReplacedTools(root);
  return pipe(
    sortProblems(problems),
    Arr.map(
      (problem) =>
        `${repositoryFiles.relative(root, problem.file)}:${String(problem.line)} ${problem.rule}`,
    ),
  );
});

/** @hime5 msch.test.replaced-tools.flags-settings-of-replaced-tools Checks that config files of turbo, husky, lefthook, knip, jscpd, ESLint, Prettier, Jest, wrangler, Terraform, Claude rules and skills-lock are each reported. */
const flagsSettingsOfReplacedTools = Effect.gen(function* flagsSettingsOfReplacedTools() {
  const findings = yield* findingsFor({
    "turbo.json": "{}\n",
    ".husky/pre-commit": "vp staged\n",
    "lefthook.yml": "pre-push: {}\n",
    "knip.json": "{}\n",
    ".jscpd.json": "{}\n",
    ".eslintrc.cjs": "module.exports = {};\n",
    "apps/web/eslint.config.ts": "export default [];\n",
    ".prettierrc": "{}\n",
    "jest.config.ts": "export default {};\n",
    "apps/web/wrangler.jsonc": "{}\n",
    "infra/main.tf": "\n",
    ".claude/rules/style.md": "# style\n",
    "skills-lock.json": "{}\n",
  });

  expect(findings).toStrictEqual([
    ".claude/rules/style.md:1 replaced-tool",
    ".eslintrc.cjs:1 replaced-tool",
    ".husky/pre-commit:1 replaced-tool",
    ".jscpd.json:1 replaced-tool",
    ".prettierrc:1 replaced-tool",
    "apps/web/eslint.config.ts:1 replaced-tool",
    "apps/web/wrangler.jsonc:1 replaced-tool",
    "infra/main.tf:1 replaced-tool",
    "jest.config.ts:1 replaced-tool",
    "knip.json:1 replaced-tool",
    "lefthook.yml:1 replaced-tool",
    "skills-lock.json:1 replaced-tool",
    "turbo.json:1 replaced-tool",
  ]);
});

/** @hime5 msch.test.replaced-tools.passes-the-tools-in-use Checks that Vite+, its hooks, fallow and Alchemy files, plus source and docs that only mention an old tool's name, produce no finding. */
const passesTheToolsInUse = Effect.gen(function* passesTheToolsInUse() {
  const findings = yield* findingsFor({
    "vite.config.ts": "export default {};\n",
    ".vite-hooks/pre-push": "vp run verify\n",
    ".fallowrc.jsonc": "{}\n",
    "apps/web/alchemy.run.ts": "export default {};\n",
    "apps/web/src/shared/lib/turbo.json.ts": "export const turbo = 1;\n",
    "docs/wrangler.md": "wrangler は使わない。\n",
  });

  expect(findings).toStrictEqual([]);
});

layer(fixtureLayer)("settings of replaced tools are not kept", (it) => {
  it.effect("flags the settings of tools the stack replaced", () => flagsSettingsOfReplacedTools);

  it.effect("passes the settings of the tools in use", () => passesTheToolsInUse);
});
