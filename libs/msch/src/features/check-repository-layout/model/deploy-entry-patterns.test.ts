import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, String as Str, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkDeployEntryPatterns } from "./deploy-entry-patterns.ts";

/** @hime5 msch.deploy-entry-patterns.test.workspace Workspace layout of the deploy entry fixtures. */
const WORKSPACE = "packages:\n  - apps/*\n";

/** @hime5 msch.deploy-entry-patterns.test.module Empty module that stands for every source file of the fixture site. */
const MODULE = "export default {};\n";

/** @hime5 msch.deploy-entry-patterns.test.stack Alchemy stack of the fixture site, naming its worker entry. */
const STACK = `import { Stack } from "alchemy";

export default Stack.make("site", { main: "./src/app/site.worker.ts" });
`;

/** @hime5 msch.deploy-entry-patterns.test.site Files of the fixture site with its worker, router and server feature. */
const SITE: Readonly<Record<string, string>> = {
  "pnpm-workspace.yaml": WORKSPACE,
  "apps/site/package.json": `{ "name": "site" }`,
  "apps/site/alchemy.run.ts": STACK,
  "apps/site/src/app/site.worker.ts": MODULE,
  "apps/site/src/app/router.ts": MODULE,
  "apps/site/src/features/edit-page/index.server.ts": MODULE,
};

const locationsIn = Effect.fn("locationsIn")(function* locationsIn(
  contents: Readonly<Record<string, string>>,
) {
  const root = yield* gitRepositoryWith({ ...SITE, ...contents });
  const files = yield* RepositoryFiles;
  const problems = yield* checkDeployEntryPatterns(root);
  const locations = pipe(
    problems,
    Arr.map(
      ({ file, line, column, rule }) => `${rule} ${files.relative(root, file)}:${line}:${column}`,
    ),
  );
  return Arr.sort(locations, Str.Order);
});

/** @hime5 msch.deploy-entry-patterns.test.reports-entry-only Case where fallow and lint patterns select only the deploy entries, which the check reports. */
const reportsPatternsThatSelectOnlyDeployEntries = Effect.gen(
  function* reportsPatternsThatSelectOnlyDeployEntries() {
    const found = yield* locationsIn({
      ".fallowrc.jsonc": `{\n  "framework": [{ "name": "workers", "entryPoints": ["src/**/*.worker.ts"] }],\n}\n`,
      "apps/site/vite.config.ts": `export default { lint: { overrides: [{ files: ["src/app/*.worker.{ts,tsx}"], rules: {} }] } };\n`,
    });

    expect(found).toStrictEqual([
      "deploy-entry-pattern .fallowrc.jsonc:2:54",
      "deploy-entry-pattern apps/site/vite.config.ts:1:48",
    ]);
  },
);

/** @hime5 msch.deploy-entry-patterns.test.accepts-others Case where the patterns also select ordinary files, so nothing is reported. */
const acceptsPatternsThatSelectOtherFiles = Effect.gen(
  function* acceptsPatternsThatSelectOtherFiles() {
    const found = yield* locationsIn({
      ".fallowrc.jsonc": `{ "entry": ["*/*/bin/*.ts"] }\n`,
      "apps/site/vite.config.ts": `export default { lint: { overrides: [{ files: ["src/app/*.ts", "src/**/*.server.ts"] }] } };\n`,
    });

    expect(found).toStrictEqual([]);
  },
);

layer(fixtureLayer)("checkDeployEntryPatterns", (it) => {
  it.effect(
    "reports a config pattern whose every match is a file an Alchemy resource names in main",
    () => reportsPatternsThatSelectOnlyDeployEntries,
  );

  it.effect(
    "accepts patterns that also select other files or no deploy entry",
    () => acceptsPatternsThatSelectOtherFiles,
  );
});
