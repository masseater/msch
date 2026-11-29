#!/usr/bin/env node
import { Array as Arr, Effect, Schema, Stdio, pipe } from "effect";

import { failWhenAny, writeJsonProblems, writeProblems } from "#/app/output.ts";
import { runCli } from "#/app/runtime.ts";
import {
  CLAUDE,
  DECISION_JUDGE,
  JUDGE_RULES,
  agentJudge,
  judgeRepository,
} from "#/features/judge-documents/index.ts";
import { JSON_FLAG } from "#/shared/lib/cli-contract.ts";
import { sortProblems } from "#/shared/lib/problem.ts";
import type { Problem } from "#/shared/lib/problem.ts";
import { RepositoryFiles } from "#/shared/lib/repository-files.ts";

const taggedError = Schema.TaggedError;

class UsageError extends taggedError<UsageError, { readonly brand: unique symbol }>()(
  "UsageError",
  { message: Schema.String },
) {}

const USAGE = `usage: msch-judge <cache directory> [${JSON_FLAG}]`;

const Arguments = Schema.Tuple([Schema.NonEmptyString]);

const cacheDirectoryOf = Effect.fn("cacheDirectoryOf")(function* cacheDirectoryOf(
  args: readonly string[],
) {
  const positional = pipe(
    args,
    Arr.filter((arg) => arg !== JSON_FLAG),
  );
  const [directory] = yield* Schema.decodeUnknownEffect(Arguments)(positional).pipe(
    Effect.mapError(() => UsageError.make({ message: USAGE })),
  );
  return directory;
});

const report = Effect.fn("report")(function* report(
  root: string,
  { problems, json }: { readonly problems: readonly Problem[]; readonly json: boolean },
) {
  if (json) {
    return yield* writeJsonProblems(problems);
  }
  return yield* writeProblems(root)(problems);
});

const judge = Effect.gen(function* judge() {
  const stdio = yield* Stdio.Stdio;
  const files = yield* RepositoryFiles;
  const args = yield* stdio.args;
  const directory = yield* cacheDirectoryOf(args);
  const root = files.resolve(".");
  const found = yield* judgeRepository(root, {
    cacheDirectory: files.resolve(directory),
    rules: JUDGE_RULES,
    decision: DECISION_JUDGE,
    agent: agentJudge(CLAUDE),
  });
  const problems = sortProblems(found);
  yield* report(root, { problems, json: Arr.contains(args, JSON_FLAG) });
  return yield* failWhenAny(problems.length);
});

runCli("msch-judge")(judge);
