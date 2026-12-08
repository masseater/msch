import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, pipe } from "effect";

/** @hime5 msch.site-entries.read-concurrency How many files are read at once while looking for site entries. */
const READ_CONCURRENCY = 16;

/** @hime5 msch.site-entries.script Recognizes TypeScript files, where site entries are written. */
const SCRIPT = /\.[cm]?tsx?$/u;

/** @hime5 msch.site-entries.skipped Recognizes tests and declaration files, which are never site entries. */
const SKIPPED = /\.test\.|\.d\.[cm]?ts$/u;

/** @hime5 msch.site-entries.server-entry-import Recognizes a file that serves an Effect UI site over HTTP. */
const SERVER_ENTRY_IMPORT = /from\s+["']@effect\/ui\/html\/HtmlServerHttp["']/u;

export const siteEntries = Effect.fn("siteEntries")(function* siteEntries(root: string) {
  const files = yield* RepositoryFiles;
  const listed = yield* files.listedFiles(root);
  const candidates = pipe(
    listed,
    Arr.filter((file) => SCRIPT.test(file) && !SKIPPED.test(file)),
  );
  const texts = yield* Effect.forEach(
    candidates,
    (file) => files.readFile(files.join(root, file)),
    { concurrency: READ_CONCURRENCY },
  );
  return pipe(
    Arr.zip(candidates, texts),
    Arr.filter(([, text]) => Option.exists(text, (value) => SERVER_ENTRY_IMPORT.test(value))),
    Arr.map(([file]) => file),
  );
});
