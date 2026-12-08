import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkWorkerBundles } from "./worker-bundles.ts";

/** Alchemy stack source that deploys one Worker from the given entry file. */
const STACK = (main: string): string =>
  `import { Stack } from "alchemy";\n\nexport default Stack.make("worker", { main: "${main}" });\n`;

/**
 * Alchemy stack source declaring a Vite website, whose entry the framework build resolves.
 * @hime5 msch.test.worker-bundles.site
 */
const SITE = `import { Website } from "@alchemy.run/cloudflare";\n\nexport const site = Website.Vite("site", { main: "./src/app/site.ts" });\n`;

/**
 * Website entry importing a module that only the framework build provides, so a plain bundle cannot
 * resolve it.
 * @hime5 msch.test.worker-bundles.framework-entry
 */
const FRAMEWORK_ENTRY = `import { handler } from "#framework-entry";\n\nexport default { fetch: handler };\n`;

/**
 * Worker entry whose relative import and cloudflare:workers import both resolve when bundled.
 * @hime5 msch.test.worker-bundles.good
 */
const GOOD = `import { answer } from "./answer.ts";\nimport { env } from "cloudflare:workers";\n\nexport default { fetch: () => new Response(String(answer) + String(env)) };\n`;

/**
 * Worker entry importing a subpath that has only a node condition, so bundling for workers fails.
 * @hime5 msch.test.worker-bundles.broken
 */
const BROKEN = `import { missing } from "#entry";\n\nexport default { fetch: () => new Response(String(missing)) };\n`;

/**
 * Checks that only the Worker whose entry cannot be bundled is reported, naming the unresolved
 * import.
 * @hime5 msch.test.worker-bundles.reports-only-workers-that-fail-to-bundle
 */
const reportsOnlyWorkersThatFailToBundle = Effect.gen(
  function* reportsOnlyWorkersThatFailToBundle() {
    const root = yield* gitRepositoryWith({
      "pnpm-workspace.yaml": "packages:\n  - apps/*\n",
      "package.json": '{ "name": "root", "private": true }\n',
      "apps/good/package.json": '{ "name": "good", "private": true }\n',
      "apps/good/alchemy.run.ts": STACK("./src/app/good.ts"),
      "apps/good/src/app/good.ts": GOOD,
      "apps/good/src/app/answer.ts": "export const answer = 42;\n",
      "apps/broken/package.json":
        '{ "name": "broken", "private": true, "imports": { "#entry": { "node": "./src/app/node.ts" } } }\n',
      "apps/broken/src/app/node.ts": "export const missing = 1;\n",
      "apps/broken/alchemy.run.ts": STACK("./src/app/broken.ts"),
      "apps/broken/src/app/broken.ts": BROKEN,
    });
    const files = yield* RepositoryFiles;
    const problems = yield* checkWorkerBundles(root);

    expect(
      pipe(
        problems,
        Arr.map(({ file, rule }) => `${files.relative(root, file)} ${rule}`),
      ),
    ).toStrictEqual(["apps/broken/src/app/broken.ts worker-bundle"]);
    expect(
      pipe(
        problems,
        Arr.map(({ message }) => message),
      ),
    ).toStrictEqual([expect.stringContaining("#entry")]);
  },
);

/**
 * Checks that website entries built by their framework are not bundled and yield no finding.
 * @hime5 msch.test.worker-bundles.leaves-framework-sites-to-their-build
 */
const leavesFrameworkSitesToTheirBuild = Effect.gen(function* leavesFrameworkSitesToTheirBuild() {
  const root = yield* gitRepositoryWith({
    "pnpm-workspace.yaml": "packages:\n  - apps/*\n",
    "package.json": '{ "name": "root", "private": true }\n',
    "apps/site/package.json": '{ "name": "site", "private": true }\n',
    "apps/site/alchemy.run.ts": SITE,
    "apps/site/src/app/site.ts": FRAMEWORK_ENTRY,
  });
  const problems = yield* checkWorkerBundles(root);

  expect(problems).toStrictEqual([]);
});

layer(fixtureLayer)("worker bundles", (it) => {
  it.effect(
    "reports a Worker entry that does not bundle and passes one that does",
    () => reportsOnlyWorkersThatFailToBundle,
  );

  it.effect(
    "does not bundle the entry of a site that its framework builds with its own plugins",
    () => leavesFrameworkSitesToTheirBuild,
  );
});
