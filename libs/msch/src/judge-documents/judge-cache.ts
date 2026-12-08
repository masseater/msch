import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Schema, pipe } from "effect";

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

const fileOf = (directory: string, key: string): Effect.Effect<string, never, RepositoryFiles> =>
  RepositoryFiles.pipe(Effect.map((files) => files.join(directory, `${key}.json`)));

/** @internal */
export const readCached = Effect.fn("readCached")(function* readCached(
  directory: string,
  key: string,
) {
  const files = yield* RepositoryFiles;
  const file = yield* fileOf(directory, key);
  const text = yield* files.readFile(file);
  return text.pipe(Option.flatMap(decodeCached));
});

/** @internal */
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
