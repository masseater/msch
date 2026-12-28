import { nodeRepositoryFiles } from "@r_masseater/repo-kit/node-repository-files";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect } from "effect";
import { Command } from "effect/cli";

import type { HookInput } from "#/run-hooks/index.ts";

import { checkEverything } from "./check-everything.ts";
import { enterRepository } from "./enter-repository.ts";
import { rootFlags } from "./json-flag.ts";
import { SUBCOMMANDS } from "./subcommands.ts";

/** @hime5 msch.cli.input */
interface Input extends HookInput {
  readonly json: boolean;
  readonly history: boolean;
}

const checks = Effect.fn(function* checks(input: Input) {
  const files = yield* RepositoryFiles;
  const root = files.resolve(".");
  if (input.json) {
    const { writeJson } = yield* Effect.promise(() => import("./repository-report.ts"));
    return yield* writeJson(root, input.history);
  }
  const { chosenHooks } = yield* Effect.promise(() => import("#/run-hooks/index.ts"));
  const chosen = chosenHooks(input, root);
  if (Arr.isReadonlyArrayNonEmpty(chosen)) {
    return yield* Effect.all(chosen, { discard: true, concurrency: 1 });
  }
  return yield* checkEverything(root, input.history);
});

/**
 * @hime5 msch.cli.command
 * @internal
 */
export const command = Command.make("msch", rootFlags, checks).pipe(
  Command.withDescription("Runs every check against the repository"),
  Command.withSubcommands(SUBCOMMANDS),
  Command.provideEffectDiscard(enterRepository),
  Command.provide(nodeRepositoryFiles),
);
