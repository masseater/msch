import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

import { parseScript } from "#/parse-script/index.ts";

import { scriptFilesIn } from "./deploy-entries.ts";

/** @hime5 msch.site-entries.read-concurrency */
const READ_CONCURRENCY = 16;

/** @hime5 msch.site-entries.server-entry-import */
const SERVER_ENTRY_MODULE = "@effect/ui/html/HtmlServerHttp";

const importsServerEntry = Effect.fn(function* importsServerEntry(
  file: string,
  text: Option.Option<string>,
) {
  if (Option.isNone(text) || !Str.includes(SERVER_ENTRY_MODULE)(text.value)) {
    return false;
  }
  const parsed = yield* Effect.promise(() => parseScript(file, text.value));
  return pipe(
    parsed.module.staticImports,
    Arr.some((entry) => entry.moduleRequest.value === SERVER_ENTRY_MODULE),
  );
});

export const siteEntries = Effect.fn(function* siteEntries(root: string) {
  const files = yield* RepositoryFiles;
  const candidates = yield* scriptFilesIn(root);
  const matched = yield* Effect.forEach(
    candidates,
    (file) =>
      Effect.gen(function* checkCandidate() {
        const text = yield* files.readFile(files.join(root, file));
        const isEntry = yield* importsServerEntry(file, text);
        if (isEntry) {
          return Option.some(file);
        }
        return Option.none();
      }),
    { concurrency: READ_CONCURRENCY },
  );
  return Arr.getSomes(matched);
});
