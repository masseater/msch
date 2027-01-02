import { failWhenAny } from "@r_masseater/msch-workspace/output";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Stdio, Stream } from "effect";
import { Command } from "effect/cli";

/** @hime5 msch.clippy-command.one-failure */
const ONE_FAILURE = 1;

/** @hime5 msch.clippy-command.message */
const MESSAGE =
  "Cargo itself printed the warnings below. CARGO_BUILD_WARNINGS=deny fails only on the warnings of rustc and Clippy, so nothing else stops these, and each one names a setting that Cargo ignores. Correct or remove what they name in Cargo.toml or .cargo/config.toml:";

const clippy = Effect.fn(function* clippy() {
  const files = yield* RepositoryFiles;
  const { clippyRun } = yield* Effect.promise(() => import("./clippy-run.ts"));
  const { passed, warnings } = yield* clippyRun(files.resolve("."));
  if (!passed) {
    return yield* failWhenAny(ONE_FAILURE);
  }
  if (Arr.isReadonlyArrayNonEmpty(warnings)) {
    const stdio = yield* Stdio.Stdio;
    yield* Stream.make(`\n${Arr.join([MESSAGE, ...warnings], "\n")}\n`).pipe(
      Stream.run(stdio.stderr()),
      Effect.orDie,
    );
    return yield* failWhenAny(ONE_FAILURE);
  }
  return yield* Effect.void;
});

/**
 * @hime5 msch.clippy-command.command
 * @internal
 */
export const clippyCommand = Command.make("clippy", {}, clippy).pipe(
  Command.withDescription("Runs Clippy and fails on the warnings that Cargo itself prints too"),
);
