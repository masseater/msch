import { ProblemList } from "@r_masseater/repo-kit/problem";
import type { Problem } from "@r_masseater/repo-kit/problem";
import { nodeServicesLayer } from "@r_masseater/repo-kit/repository-files";
import { Effect, Layer, Schema, Stream } from "effect";
import { ChildProcess } from "effect/process";
import type { ChildProcessSpawner } from "effect/process";

import { mschPlugin } from "#/features/report-problems/index.ts";
import { JSON_FLAG } from "#/shared/lib/cli-contract.ts";

/**
 * Location of the msch command run as a child process to collect problems.
 * @hime5 msch.oxlint.cli-path
 */
const CLI_PATH = new URL(import.meta.resolve("@r_masseater/msch/cli")).pathname;

/** Parses the JSON printed by the msch command into problems. */
const decodeProblems = Schema.decodeUnknownEffect(Schema.fromJsonString(ProblemList));

/**
 * Problems last found for each working directory, served to the editor while a new run finishes.
 * @hime5 msch.oxlint.known-problems
 */
const known = new Map<string, readonly Problem[]>();

/** Runs the msch checks in a directory and collects the problems they report. */
const findProblems = (
  cwd: string,
): Effect.Effect<readonly Problem[], never, ChildProcessSpawner.ChildProcessSpawner> =>
  Effect.gen(function* runChecks() {
    const handle = yield* ChildProcess.make(process.execPath, [CLI_PATH, JSON_FLAG], {
      cwd,
      stdin: "ignore",
    });
    const text = yield* handle.stdout.pipe(Stream.decodeText(), Stream.mkString);
    yield* handle.exitCode;
    return yield* decodeProblems(text);
  }).pipe(Effect.scoped, Effect.orDie);

/** Provides the Node services that spawning a child process needs. */
const withServices = <Value>(
  program: Effect.Effect<Value, never, ChildProcessSpawner.ChildProcessSpawner>,
): Effect.Effect<Value> =>
  Layer.build(nodeServicesLayer).pipe(
    Effect.flatMap((context) => Effect.provideContext(program, context)),
    Effect.scoped,
  );

/** Runs the checks for a directory and caches what they found. */
const remember = (cwd: string): Effect.Effect<void> =>
  findProblems(cwd).pipe(
    withServices,
    Effect.flatMap((found) =>
      Effect.sync(() => {
        known.set(cwd, found);
      }),
    ),
  );

/**
 * Answers the cached problems for a directory at once, starting a background run the first time it
 * is asked.
 */
const loadProblems = (cwd: string): readonly Problem[] => {
  if (!known.has(cwd)) {
    known.set(cwd, []);
    Effect.runFork(remember(cwd));
  }
  return known.get(cwd) ?? [];
};

await Effect.runPromise(remember(process.cwd()));

export default mschPlugin(loadProblems);
