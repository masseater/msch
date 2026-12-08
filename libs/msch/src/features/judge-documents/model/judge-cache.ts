import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Schema, pipe } from "effect";

import type { JudgeInput } from "./judge-input.ts";
import type { JudgeIdentity } from "./judge.ts";
import { DecidedVerdictSchema, isDecided } from "./verdict.ts";
import type { Verdict } from "./verdict.ts";

/** Serializes the inputs of a judgment to JSON text so they can be hashed into a cache key. */
const encodeJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

/**
 * Reads a stored judgment file back into a decided verdict, yielding nothing when the file is
 * unreadable or stale.
 */
const decodeCached = Schema.decodeUnknownOption(Schema.fromJsonString(DecidedVerdictSchema));

/** Turns a decided verdict into the JSON text stored in the judgment cache. */
const encodeCached = Schema.encodeEffect(Schema.fromJsonString(DecidedVerdictSchema));

/**
 * Picks the parts of a rule that change its verdict, so editing a rule invalidates its cached
 * judgments while unrelated fields do not.
 */
const ruleKey = ({ rule }: JudgeInput): unknown => {
  if (rule.kind === "decision") {
    return { kind: rule.kind, id: rule.id, question: rule.question, cutoff: rule.cutoff };
  }
  return { kind: rule.kind, id: rule.id, question: rule.question, context: rule.context };
};

/**
 * Hashes the model identity, rule, target and context of a judgment into the key its cached verdict
 * is stored under.
 * @internal
 */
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

/** Path of the cache file that holds the verdict stored under a key. */
const fileOf = (directory: string, key: string): Effect.Effect<string, never, RepositoryFiles> =>
  RepositoryFiles.pipe(Effect.map((files) => files.join(directory, `${key}.json`)));

/**
 * Looks up a previously decided verdict in the cache directory so the model is not asked again.
 * @internal
 */
export const readCached = Effect.fn("readCached")(function* readCached(
  directory: string,
  key: string,
) {
  const files = yield* RepositoryFiles;
  const file = yield* fileOf(directory, key);
  const text = yield* files.readFile(file);
  return text.pipe(Option.flatMap(decodeCached));
});

/**
 * Stores a decided verdict in the cache directory, skipping undecided ones so they are retried next
 * run.
 * @internal
 */
export const writeCached = Effect.fn("writeCached")(function* writeCached(
  directory: string,
  { key, verdict }: { readonly key: string; readonly verdict: Verdict },
) {
  if (!isDecided(verdict)) {
    return;
  }
  const files = yield* RepositoryFiles;
  const file = yield* fileOf(directory, key);
  const text = yield* encodeCached(verdict).pipe(Effect.orDie);
  yield* files.writeFile(file, text);
});
