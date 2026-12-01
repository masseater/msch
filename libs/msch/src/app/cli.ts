import { VpToolsError, runVpa } from "@r_masseater/vite-plus-adopt";
import { Array as Arr, Effect, Option, Schema, Stdio, Stream } from "effect";
import { Command } from "effect/cli";

import { RepositoryFiles } from "#/shared/lib/repository-files.ts";
import manifest from "#package.json" with { type: "json" };

import { rootFlags } from "./json-flag.ts";
import { failWhenAny } from "./output.ts";
import { reportProblemCount, writeJson } from "./repository-report.ts";
import { runCli } from "./runtime.ts";
import { SUBCOMMANDS } from "./subcommands.ts";

const NO_PROBLEMS = 0;
const ONE_FAILURE = 1;
const NO_CONFIG = "config-missing";
const PREPARE = "prepare";
const STAGED = "staged";
const PRE_PUSH = "pre-push";
const COMMIT_MSG = "commit-msg";
const MESSAGE = "message";
const FLAG_PREFIX = "--";

const writeStderr = Effect.fn("writeStderr")(function* writeStderr(text: string) {
  const stdio = yield* Stdio.Stdio;
  yield* Stream.make(text).pipe(Stream.run(stdio.stderr()), Effect.orDie);
});

const failuresOf = (
  args: readonly string[],
  kind: string,
  message: string,
): Effect.Effect<number, never, Stdio.Stdio> => {
  if (Arr.isReadonlyArrayEmpty(args) && kind === NO_CONFIG) {
    return Effect.succeed(NO_PROBLEMS);
  }
  return writeStderr(`${message}\n`).pipe(Effect.as(ONE_FAILURE));
};

type VpaRun = ReturnType<typeof runVpa>;

const toolChecks = (
  root: string,
  args: readonly string[],
): Effect.Effect<
  number,
  Exclude<Effect.Error<VpaRun>, VpToolsError>,
  Effect.Services<VpaRun> | Stdio.Stdio
> =>
  runVpa(root, args).pipe(
    Effect.as(NO_PROBLEMS),
    Effect.catchIf(Schema.is(VpToolsError), (failure) =>
      failuresOf(args, failure.kind, failure.message),
    ),
  );

const checkEverything = Effect.fn("checkEverything")(function* checkEverything(root: string) {
  const problemCount = yield* reportProblemCount(root);
  const toolFailures = yield* toolChecks(root, []);
  return yield* failWhenAny(problemCount + toolFailures);
});

interface HookInput {
  readonly json: boolean;
  readonly prepare: boolean;
  readonly staged: boolean;
  readonly prePush: boolean;
  readonly commitMsg: Option.Option<string>;
  readonly message: Option.Option<string>;
}

const switched = (on: boolean, flag: string): readonly string[] => {
  if (on) {
    return [`${FLAG_PREFIX}${flag}`];
  }
  return [];
};

const valued = (value: Option.Option<string>, flag: string): readonly string[] =>
  Option.match(value, {
    onNone: (): readonly string[] => [],
    onSome: (text) => [`${FLAG_PREFIX}${flag}`, text],
  });

const hookArguments = (input: HookInput): readonly string[] => [
  ...switched(input.prepare, PREPARE),
  ...switched(input.staged, STAGED),
  ...switched(input.prePush, PRE_PUSH),
  ...valued(input.commitMsg, COMMIT_MSG),
  ...valued(input.message, MESSAGE),
];

const checks = Effect.fn("checks")(function* checks(input: HookInput) {
  const files = yield* RepositoryFiles;
  const root = files.resolve(".");
  if (input.json) {
    return yield* writeJson(root);
  }
  const args = hookArguments(input);
  if (Arr.isReadonlyArrayNonEmpty(args)) {
    return yield* toolChecks(root, args).pipe(Effect.flatMap(failWhenAny));
  }
  return yield* checkEverything(root);
});

const msch = Command.make("msch", rootFlags, checks).pipe(
  Command.withDescription("Runs every check against the repository"),
  Command.withSubcommands(SUBCOMMANDS),
);

/** @internal */
export const runMsch = (): void => {
  runCli("msch")(Command.run(msch, { version: manifest.version }));
};
