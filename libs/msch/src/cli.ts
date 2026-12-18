import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option } from "effect";
import { Command } from "effect/cli";

import { rootFlags } from "#/json-flag.ts";
import { failWhenAny } from "#/output.ts";
import { runCli } from "#/runtime.ts";
import manifest from "#package.json" with { type: "json" };

import { SUBCOMMANDS } from "./subcommands.ts";

/** @hime5 msch.cli.prepare-flag */
const PREPARE = "prepare";

/** @hime5 msch.cli.staged-flag */
const STAGED = "staged";

/** @hime5 msch.cli.pre-push-flag */
const PRE_PUSH = "pre-push";

/** @hime5 msch.cli.commit-msg-flag */
const COMMIT_MSG = "commit-msg";

/** @hime5 msch.cli.message-flag */
const MESSAGE = "message";

/** @hime5 msch.cli.flag-prefix */
const FLAG_PREFIX = "--";

const checkEverything = Effect.fn("checkEverything")(function* checkEverything(root: string) {
  const [report, tools] = yield* Effect.promise(() =>
    Promise.all([import("./repository-report.ts"), import("./tool-checks.ts")]),
  );
  const problemCount = yield* report.reportProblemCount(root);
  const toolFailures = yield* tools.toolChecks(root, []);
  return yield* failWhenAny(problemCount + toolFailures);
});

/** @hime5 msch.cli.hook-input */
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
    const { writeJson } = yield* Effect.promise(() => import("./repository-report.ts"));
    return yield* writeJson(root);
  }
  const args = hookArguments(input);
  if (Arr.isReadonlyArrayNonEmpty(args)) {
    const { toolChecks } = yield* Effect.promise(() => import("./tool-checks.ts"));
    return yield* toolChecks(root, args).pipe(Effect.flatMap(failWhenAny));
  }
  return yield* checkEverything(root);
});

/** @hime5 msch.cli.root-command */
const msch = Command.make("msch", rootFlags, checks).pipe(
  Command.withDescription("Runs every check against the repository"),
  Command.withSubcommands(SUBCOMMANDS),
);

/** @internal */
export const runMsch = (): void => {
  msch.pipe(Command.run({ version: manifest.version }), runCli("msch"));
};
