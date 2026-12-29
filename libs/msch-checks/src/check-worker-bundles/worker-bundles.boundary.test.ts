import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkWorkerBundles } from "./worker-bundles.ts";

const STACK = (main: string): string =>
  `import { Stack } from "alchemy";\n\nexport default Stack.make("worker", { main: "${main}" });\n`;

/** @hime5 msch.test.worker-bundles.site */
const SITE = `import { Website } from "@alchemy.run/cloudflare";\n\nexport const site = Website.Vite("site", { main: "./src/app/site.ts" });\n`;

/** @hime5 msch.test.worker-bundles.framework-entry */
const FRAMEWORK_ENTRY = `import { handler } from "#framework-entry";\n\nexport default { fetch: handler };\n`;

/** @hime5 msch.test.worker-bundles.good */
const GOOD = `import { answer } from "./answer.ts";\nimport { env } from "cloudflare:workers";\n\nexport default { fetch: () => new Response(String(answer) + String(env)) };\n`;

/** @hime5 msch.test.worker-bundles.broken */
const BROKEN = `import { missing } from "#entry";\n\nexport default { fetch: () => new Response(String(missing)) };\n`;

/** @hime5 msch.test.worker-bundles.reports-only-workers-that-fail-to-bundle */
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

/** @hime5 msch.test.worker-bundles.leaves-framework-sites-to-their-build */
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

/** @hime5 msch.test.worker-bundles.durable-object */
const DURABLE_OBJECT = `import migrations from "./migrations.js";\n\nexport default { fetch: () => Response.json(migrations) };\n`;

/** @hime5 msch.test.worker-bundles.migrations */
const MIGRATIONS = `import m0000 from "./0000_init/migration.sql";\n\nexport default { migrations: { m0000 } };\n`;

/** @hime5 msch.test.worker-bundles.reads-text-modules-as-alchemy-does */
const readsTextModulesAsAlchemyDoes = Effect.gen(function* readsTextModulesAsAlchemyDoes() {
  const root = yield* gitRepositoryWith({
    "pnpm-workspace.yaml": "packages:\n  - apps/*\n",
    "package.json": '{ "name": "root", "private": true }\n',
    "apps/guild/package.json": '{ "name": "guild", "private": true }\n',
    "apps/guild/alchemy.run.ts": STACK("./src/app/guild.ts"),
    "apps/guild/src/app/guild.ts": DURABLE_OBJECT,
    "apps/guild/src/app/migrations.js": MIGRATIONS,
    "apps/guild/src/app/0000_init/migration.sql": "CREATE TABLE `message` (`id` text NOT NULL);\n",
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

  it.effect(
    "bundles the SQL that the migrations of a Durable Object import, as Alchemy does",
    () => readsTextModulesAsAlchemyDoes,
  );
});
