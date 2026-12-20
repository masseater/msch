import { inSqliteStore } from "@r_masseater/node-repo/sqlite-store";
import type { SqliteStoreOptions } from "@r_masseater/node-repo/sqlite-store";
import { Effect, Option, Schema, pipe } from "effect";

import { alchemyRuntimeClasses } from "./alchemy-runtime-classes.ts";
import { deployEntries } from "./deploy-entries.ts";
import { launchedEntries } from "./launched-entries.ts";
import { siteEntries } from "./site-entries.ts";

/** @hime5 msch.recorded-entries.file */
export const ENTRIES_FILE = "node_modules/.msch/entries.db";

/** @hime5 msch.recorded-entries.key */
const ENTRIES_KEY = "entries";

/** @hime5 msch.recorded-entries.entries-schema */
const EntriesSchema = Schema.Struct({
  deploy: Schema.Array(Schema.String),
  site: Schema.Array(Schema.String),
  launched: Schema.Array(Schema.String),
  runtimeClasses: Schema.Array(Schema.String),
});

export type Entries = typeof EntriesSchema.Type;

/** @hime5 msch.recorded-entries.entries-json */
const EntriesJson = Schema.fromJsonString(EntriesSchema);

const decodeEntries = Schema.decodeUnknownOption(EntriesJson);

const storeOf = (root: string): SqliteStoreOptions => ({ file: `${root}/${ENTRIES_FILE}` });

export const writeEntries = Effect.fn(function* writeEntries(root: string) {
  const entries: Entries = {
    deploy: yield* deployEntries(root),
    site: yield* siteEntries(root),
    launched: yield* launchedEntries(root),
    runtimeClasses: yield* alchemyRuntimeClasses(root),
  };
  const text = yield* Schema.encodeEffect(EntriesJson)(entries).pipe(Effect.orDie);
  yield* inSqliteStore(storeOf(root), (store) => store.set(ENTRIES_KEY, text)).pipe(Effect.orDie);
  return entries;
});

export const recordedEntries = Effect.fn(function* recordedEntries(root: string) {
  const text = yield* inSqliteStore(storeOf(root), (store) => store.get(ENTRIES_KEY)).pipe(
    Effect.orDie,
  );
  const recorded = pipe(Option.fromUndefinedOr(text), Option.flatMap(decodeEntries));
  if (Option.isSome(recorded)) {
    return recorded.value;
  }
  return yield* writeEntries(root);
});
