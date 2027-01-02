import { ENTRIES_DIRECTORY } from "@r_masseater/msch-vocabulary";
import { localStore } from "@r_masseater/node-repo/local-state";
import { Effect, Option, Schema, pipe } from "effect";
import { KeyValueStore } from "effect/persistence";

import { alchemyRuntimeClasses } from "./alchemy-runtime-classes.ts";
import { deployEntries } from "./deploy-entries.ts";
import { launchedEntries } from "./launched-entries.ts";
import { siteEntries } from "./site-entries.ts";
import { usedDependencies } from "./used-dependencies.ts";

/** @hime5 msch.recorded-entries.key */
const ENTRIES_KEY = "entries";

/** @hime5 msch.recorded-entries.used */
const UsedSchema = Schema.Struct({
  directory: Schema.String,
  names: Schema.Array(Schema.String),
});

/** @hime5 msch.recorded-entries.entries-schema */
const EntriesSchema = Schema.Struct({
  deploy: Schema.Array(Schema.String),
  site: Schema.Array(Schema.String),
  launched: Schema.Array(Schema.String),
  runtimeClasses: Schema.Array(Schema.String),
  used: Schema.Array(UsedSchema),
});

export type Entries = typeof EntriesSchema.Type;

/** @hime5 msch.recorded-entries.entries-json */
const EntriesJson = Schema.fromJsonString(EntriesSchema);

const decodeEntries = Schema.decodeUnknownOption(EntriesJson);

const storeIn = (root: string): ReturnType<typeof localStore> =>
  localStore({ in: `${root}/${ENTRIES_DIRECTORY}`, name: ENTRIES_KEY });

export const writeEntries = Effect.fn(function* writeEntries(root: string) {
  const entries: Entries = {
    deploy: yield* deployEntries(root),
    site: yield* siteEntries(root),
    launched: yield* launchedEntries(root),
    runtimeClasses: yield* alchemyRuntimeClasses(root),
    used: yield* usedDependencies(root),
  };
  const text = yield* Schema.encodeEffect(EntriesJson)(entries).pipe(Effect.orDie);
  yield* KeyValueStore.KeyValueStore.pipe(
    Effect.flatMap((store) => store.set(ENTRIES_KEY, text)),
    Effect.provide([storeIn(root)]),
    Effect.orDie,
  );
  return entries;
});

export const recordedEntries = Effect.fn(function* recordedEntries(root: string) {
  const text = yield* KeyValueStore.KeyValueStore.pipe(
    Effect.flatMap((store) => store.get(ENTRIES_KEY)),
    Effect.provide([storeIn(root)]),
    Effect.orDie,
  );
  const recorded = pipe(Option.fromUndefinedOr(text), Option.flatMap(decodeEntries));
  if (Option.isSome(recorded)) {
    return recorded.value;
  }
  return yield* writeEntries(root);
});
