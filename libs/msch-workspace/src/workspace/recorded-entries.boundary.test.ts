import { layer } from "@effect/vitest";
import { ENTRIES_DIRECTORY } from "@r_masseater/msch-vocabulary";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Effect } from "effect";
import { expect } from "vite-plus/test";

import { recordedEntries, writeEntries } from "./recorded-entries.ts";

/** @hime5 msch.test.recorded-entries.server-entry */
const SERVER_ENTRY = `import { layerHttp } from "@effect/ui/html/HtmlServerHttp";\n\nexport default layerHttp(App, { routes });\n`;

/** @hime5 msch.test.recorded-entries.entry-path */
const ENTRY_PATH = "apps/docs/src/app/entry.server.ts";

/** @hime5 msch.test.recorded-entries.found */
const FOUND = { deploy: [], site: [ENTRY_PATH], launched: [], runtimeClasses: [], used: [] };

/** @hime5 msch.test.recorded-entries.writes-when-missing */
const writesWhenMissing = Effect.gen(function* writesWhenMissing() {
  const files = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith({ [ENTRY_PATH]: SERVER_ENTRY });
  const found = yield* recordedEntries(root);

  const written = yield* files.exists(files.join(root, ENTRIES_DIRECTORY));

  expect(found).toStrictEqual(FOUND);
  expect(written).toBe(true);
});

/** @hime5 msch.test.recorded-entries.reads-written */
const readsWrittenEntries = Effect.gen(function* readsWrittenEntries() {
  const files = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith({ [ENTRY_PATH]: SERVER_ENTRY });
  yield* writeEntries(root);
  yield* files.removeFile(files.join(root, ENTRY_PATH));
  const found = yield* recordedEntries(root);

  expect(found).toStrictEqual(FOUND);
});

layer(fixtureLayer)("recordedEntries", (it) => {
  it.effect("finds and writes the entries when the file is missing", () => writesWhenMissing);

  it.effect("reads the written entries without reading the sources", () => readsWrittenEntries);
});
