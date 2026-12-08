import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Effect, Option, Schema, pipe } from "effect";

import { deployEntries } from "./deploy-entries.ts";
import { siteEntries } from "./site-entries.ts";

/** @hime5 msch.recorded-entries.file File, relative to the repository root, where the entries task writes the deploy and site entries for the config to read, so that loading the config does not open every source. */
export const ENTRIES_FILE = "node_modules/.msch/entries.json";

const EntriesSchema = Schema.Struct({
  deploy: Schema.Array(Schema.String),
  site: Schema.Array(Schema.String),
});

export type Entries = typeof EntriesSchema.Type;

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
