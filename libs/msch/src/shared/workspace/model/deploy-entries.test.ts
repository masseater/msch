import { layer } from "@effect/vitest";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, String as Str } from "effect";
import { expect } from "vite-plus/test";

import { bundledEntries, deployEntries } from "./deploy-entries.ts";

/**
 * Empty default-exporting module used as the content of entry files.
 * @hime5 msch.test.deploy-entries.module
 */
const MODULE = "export default {};\n";

/**
 * Alchemy stack whose Worker names its main file directly.
 * @hime5 msch.test.deploy-entries.stack
 */
const STACK = `import { Workers } from "@alchemy.run/cloudflare";
import { Stack } from "alchemy";

export default Stack.make("site", Workers.Worker("site", { main: "./src/app/site.ts" }));
`;

/**
 * Feature module declaring a Worker whose main is computed from a URL relative to it.
 * @hime5 msch.test.deploy-entries.nested-worker
 */
const NESTED = `import { Workers } from "@alchemy.run/cloudflare";

export const guard = Workers.Worker("guard", {
  main: decodeURIComponent(new URL("./honeypot.ts", import.meta.url).pathname),
});
`;

/**
 * Stack with a Vite website, which its framework builds, beside a Worker that Alchemy bundles.
 * @hime5 msch.test.deploy-entries.framework-site
 */
const FRAMEWORK_SITE = `import { Website, Workers } from "@alchemy.run/cloudflare";

export const web = Website.Vite("Web", { main: "src/app/server.ts" });

export const feed = Workers.Worker("feed", { main: "./src/app/feed.ts" });
`;

/**
 * Module with a main field that is not an Alchemy resource and must be ignored.
 * @hime5 msch.test.deploy-entries.unrelated
 */
const UNRELATED = `export const manifest = { main: "./src/app/other.ts" };\n`;

/**
 * Checks that main files named by Alchemy resources are found wherever they are declared, and other
 * objects are ignored.
 * @hime5 msch.test.deploy-entries.reads-main-of-resources
 */
const readsMainOfAlchemyResources = Effect.gen(function* readsMainOfAlchemyResources() {
  const root = yield* gitRepositoryWith({
    "apps/site/alchemy.run.ts": STACK,
    "apps/site/src/app/site.ts": MODULE,
    "apps/site/src/app/other.ts": MODULE,
    "apps/site/src/shared/lib/manifest.ts": UNRELATED,
    "infra/account/src/features/guard-edge/model/edge-guard.ts": NESTED,
    "infra/account/src/features/guard-edge/model/honeypot.ts": MODULE,
  });
  const found = yield* deployEntries(root);

  expect(Arr.sort(found, Str.Order)).toStrictEqual([
    "apps/site/src/app/site.ts",
    "infra/account/src/features/guard-edge/model/honeypot.ts",
  ]);
});

/**
 * Checks that a framework site's main is deployed but not among the entries Alchemy bundles.
 * @hime5 msch.test.deploy-entries.separates-framework-sites
 */
const separatesFrameworkSites = Effect.gen(function* separatesFrameworkSites() {
  const root = yield* gitRepositoryWith({
    "apps/web/alchemy.run.ts": FRAMEWORK_SITE,
    "apps/web/src/app/server.ts": MODULE,
    "apps/web/src/app/feed.ts": MODULE,
  });
  const deployed = yield* deployEntries(root);

  expect(Arr.sort(deployed, Str.Order)).toStrictEqual([
    "apps/web/src/app/feed.ts",
    "apps/web/src/app/server.ts",
  ]);

  const bundled = yield* bundledEntries(root);

  expect(bundled).toStrictEqual(["apps/web/src/app/feed.ts"]);
});

layer(fixtureLayer)("deployEntries", (it) => {
  it.effect(
    "finds the files that Alchemy resources name in main, wherever they live",
    () => readsMainOfAlchemyResources,
  );

  it.effect(
    "keeps the main of a site that its framework builds as a deploy entry, but not as one that Alchemy bundles",
    () => separatesFrameworkSites,
  );
});
