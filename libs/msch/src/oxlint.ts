import { nodeServicesLayer } from "@r_masseater/repo-kit/node-repository-files";
import { problemsCodec } from "@r_masseater/repo-kit/problem";
import type { describeFinding } from "@r_masseater/repo-kit/problem";
import { Effect, Layer, Schema, Stream } from "effect";
import { ChildProcess } from "effect/process";
import type { ChildProcessSpawner } from "effect/process";

import { JSON_FLAG } from "#/cli-contract.ts";
import { mschPlugin } from "#/report-problems/index.ts";

type Problem = Parameters<typeof describeFinding>[0];

/** @hime5 msch.oxlint.cli-path */
const CLI_PATH = new URL(import.meta.resolve("@r_masseater/msch/cli")).pathname;

const decodeProblems = Schema.decodeUnknownEffect(problemsCodec());

/** @hime5 msch.oxlint.known-problems */
const known = new Map<string, readonly Problem[]>();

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

const withServices = <Value>(
  program: Effect.Effect<Value, never, ChildProcessSpawner.ChildProcessSpawner>,
): Effect.Effect<Value> =>
  Layer.build(nodeServicesLayer).pipe(
    Effect.flatMap((context) => Effect.provideContext(program, context)),
    Effect.scoped,
  );

const remember = (cwd: string): Effect.Effect<void> =>
  findProblems(cwd).pipe(
    withServices,
    Effect.flatMap((found) =>
      Effect.sync(() => {
        known.set(cwd, found);
      }),
    ),
  );

const loadProblems = (cwd: string): readonly Problem[] => {
  if (!known.has(cwd)) {
    known.set(cwd, []);
    Effect.runFork(remember(cwd));
  }
  return known.get(cwd) ?? [];
};

await Effect.runPromise(remember(process.cwd()));

export default mschPlugin(loadProblems);
