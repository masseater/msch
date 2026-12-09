import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Effect, Option, Schema, pipe } from "effect";

import { deployEntries } from "./deploy-entries.ts";
import { siteEntries } from "./site-entries.ts";

/** @hime5 msch.recorded-entries.file */
export const ENTRIES_FILE = "node_modules/.msch/entries.json";

/** @hime5 msch.recorded-entries.entries-schema */
const EntriesSchema = Schema.Struct({
  deploy: Schema.Array(Schema.String),
  site: Schema.Array(Schema.String),
});

export type Entries = typeof EntriesSchema.Type;

/** @hime5 msch.recorded-entries.entries-json */
const EntriesJson = Schema.fromJsonString(EntriesSchema);

const decodeEntries = Schema.decodeUnknownOption(EntriesJson);

export const writeEntries = Effect.fn("writeEntries")(function* writeEntries(root: string) {
  const files = yield* RepositoryFiles;
  const entries: Entries = { deploy: yield* deployEntries(root), site: yield* siteEntries(root) };
  const text = yield* Schema.encodeEffect(EntriesJson)(entries).pipe(Effect.orDie);
  yield* files.writeFile(files.join(root, ENTRIES_FILE), text);
  return entries;
});

export const recordedEntries = Effect.fn("recordedEntries")(function* recordedEntries(
  root: string,
) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(files.join(root, ENTRIES_FILE));
  const recorded = pipe(text, Option.flatMap(decodeEntries));
  if (Option.isSome(recorded)) {
    return recorded.value;
  }
  return yield* writeEntries(root);
});
