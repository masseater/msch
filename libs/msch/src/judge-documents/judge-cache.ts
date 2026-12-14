import { withSqliteStore } from "@r_masseater/node-repo/sqlite-store";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Schema, pipe } from "effect";
import { KeyValueStore } from "effect/persistence";

import type { JudgeInput } from "./judge-input.ts";
import type { JudgeIdentity } from "./judge.ts";
import { DecidedVerdictSchema, isDecided } from "./verdict.ts";
import type { Verdict } from "./verdict.ts";

const encodeJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

const decodeCached = Schema.decodeUnknownOption(Schema.fromJsonString(DecidedVerdictSchema));

const encodeCached = Schema.encodeEffect(Schema.fromJsonString(DecidedVerdictSchema));

const ruleKey = ({ rule }: JudgeInput): unknown => {
  if (rule.kind === "decision") {
    return { kind: rule.kind, id: rule.id, question: rule.question, cutoff: rule.cutoff };
  }
  return { kind: rule.kind, id: rule.id, question: rule.question, context: rule.context };
};

/** @internal */
export const cacheKeyOf = Effect.fn("cacheKeyOf")(function* cacheKeyOf(
  input: JudgeInput,
  identity: JudgeIdentity,
) {
  const files = yield* RepositoryFiles;
  const json = yield* encodeJson({
    ...identity,
    rule: ruleKey(input),
    target: input.target,
    context: pipe(
      input.context,
      Arr.map(({ name, text }) => [name, text]),
    ),
  }).pipe(Effect.orDie);
  return yield* files.hash(json);
});

/** @hime5 msch.judge-cache.file */
const CACHE_FILE = "verdicts.db";

/** @internal */
export const inVerdictStore = (directory: string): ReturnType<typeof withSqliteStore> =>
  withSqliteStore({ file: `${directory}/${CACHE_FILE}` });

/** @internal */
export const readCached = Effect.fn("readCached")(function* readCached(key: string) {
  const store = yield* KeyValueStore.KeyValueStore;
  const text = yield* store.get(key).pipe(Effect.orDie);
  return pipe(Option.fromUndefinedOr(text), Option.flatMap(decodeCached));
});

/** @internal */
export const writeCached = Effect.fn("writeCached")(function* writeCached({
  key,
  verdict,
}: {
  readonly key: string;
  readonly verdict: Verdict;
}) {
  if (!isDecided(verdict)) {
    return;
  }
  const store = yield* KeyValueStore.KeyValueStore;
  const text = yield* encodeCached(verdict).pipe(Effect.orDie);
  yield* store.set(key, text).pipe(Effect.orDie);
});
