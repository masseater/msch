import { layer } from "@effect/vitest";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, String as Str } from "effect";
import { expect } from "vite-plus/test";

import { siteEntries } from "./site-entries.ts";

/**
 * Source that imports the Effect UI HTTP layer, which marks a file as a site's server entry.
 * @hime5 msch.test.site-entries.server-entry
 */
const SERVER_ENTRY = `import { layerHttp } from "@effect/ui/html/HtmlServerHttp";

export default layerHttp(App, { routes });
`;

/**
 * Source that imports Effect UI HTML but not its HTTP layer, so it must not count as a server
 * entry.
 * @hime5 msch.test.site-entries.other-import
 */
const OTHER_IMPORT = `import { Html } from "@effect/ui/html";\n\nexport default Html;\n`;

/**
 * Checks that server entries are found by their import wherever they live, skipping tests and other
 * imports.
 * @hime5 msch.test.site-entries.finds-server-entries
 */
const findsServerEntriesByTheirImport = Effect.gen(function* findsServerEntriesByTheirImport() {
  const root = yield* gitRepositoryWith({
    "apps/docs/src/app/entry.server.ts": SERVER_ENTRY,
    "apps/docs/src/app/app.ts": OTHER_IMPORT,
    "apps/blog/src/app/pages.ts": SERVER_ENTRY,
    "apps/blog/src/app/pages.test.ts": SERVER_ENTRY,
  });
  const found = yield* siteEntries(root);

  expect(Arr.sort(found, Str.Order)).toStrictEqual([
    "apps/blog/src/app/pages.ts",
    "apps/docs/src/app/entry.server.ts",
  ]);
});

layer(fixtureLayer)("siteEntries", (it) => {
  it.effect(
    "finds the files that import the Effect UI HTTP layer, wherever they live",
    () => findsServerEntriesByTheirImport,
  );
});
