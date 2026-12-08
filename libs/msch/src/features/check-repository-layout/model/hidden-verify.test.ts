import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkHiddenVerify } from "./hidden-verify.ts";

/** @hime5 msch.test.hidden-verify.workspace-manifest */
const WORKSPACE = "packages:\n  - apps/*\n";

/** @hime5 msch.test.hidden-verify.verify-tasks */
const VERIFY = `{ verify: { command: [], dependsOn: ["cargo"] }, cargo: "cargo test" }`;

const rulesIn = Effect.fn("rulesIn")(function* rulesIn(contents: Readonly<Record<string, string>>) {
  const root = yield* gitRepositoryWith({ "pnpm-workspace.yaml": WORKSPACE, ...contents });
  const files = yield* RepositoryFiles;
  const problems = yield* checkHiddenVerify(root);
  return pipe(
    problems,
    Arr.map(({ file, rule }) => `${rule} ${files.relative(root, file)}`),
  );
});

/** @hime5 msch.test.hidden-verify.reports-verify-from-a-helper */
const reportsVerifyFromAHelper = Effect.gen(function* reportsVerifyFromAHelper() {
  const found = yield* rulesIn({
    "apps/helper/package.json": `{ "name": "helper" }`,
    "apps/helper/tasks.ts": `export const tasks = ${VERIFY};\n`,
    "apps/helper/vite.config.ts": `import { tasks } from "./tasks.ts";\n\nexport default { run: { tasks } };\n`,
    "apps/literal/package.json": `{ "name": "literal" }`,
    "apps/literal/vite.config.ts": `export default { run: { tasks: ${VERIFY} } };\n`,
    "apps/none/package.json": `{ "name": "none" }`,
    "apps/none/vite.config.ts": `export default { run: { tasks: { cargo: "cargo test" } } };\n`,
  });

  expect(found).toStrictEqual(["hidden-verify apps/helper/vite.config.ts"]);
});

layer(fixtureLayer)("hidden verify", (it) => {
  it.effect(
    "reports a workspace whose verify task the root cannot read without running its vite.config.ts",
    () => reportsVerifyFromAHelper,
  );
});
