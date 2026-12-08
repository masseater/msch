import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option } from "effect";
import { Command } from "effect/cli";

import { rootFlags } from "#/shared/lib/json-flag.ts";
import { failWhenAny } from "#/shared/lib/output.ts";
import { runCli } from "#/shared/lib/runtime.ts";
import manifest from "#package.json" with { type: "json" };

import { reportProblemCount, writeJson } from "./repository-report.ts";
import { SUBCOMMANDS } from "./subcommands.ts";
import { toolChecks } from "./tool-checks.ts";

/**
 * Flag that runs the checks belonging to the prepare git hook.
 * @hime5 msch.cli.prepare-flag
 */
const PREPARE = "prepare";

/**
 * Flag that limits the checks to staged files for the pre-commit hook.
 * @hime5 msch.cli.staged-flag
 */
const STAGED = "staged";

/**
 * Flag that runs the checks belonging to the pre-push git hook.
 * @hime5 msch.cli.pre-push-flag
 */
const PRE_PUSH = "pre-push";

/**
 * Flag that passes the commit message file to the commit-msg checks.
 * @hime5 msch.cli.commit-msg-flag
 */
const COMMIT_MSG = "commit-msg";

/**
 * Flag that passes commit message text directly to the message checks.
 * @hime5 msch.cli.message-flag
 */
const MESSAGE = "message";

/**
 * Dashes prepended to a long option when forwarding hook options to the tool checks.
 * @hime5 msch.cli.flag-prefix
 */
const FLAG_PREFIX = "--";

/** Runs the repository report and every tool check, failing when either finds problems. */
const checkEverything = Effect.fn("checkEverything")(function* checkEverything(root: string) {
  const problemCount = yield* reportProblemCount(root);
  const toolFailures = yield* toolChecks(root, []);
  return yield* failWhenAny(problemCount + toolFailures);
});

/** Options the root command accepts: JSON output and the git hook the checks run for. */
interface HookInput {
  readonly json: boolean;
  readonly prepare: boolean;
  readonly staged: boolean;
  readonly prePush: boolean;
  readonly commitMsg: Option.Option<string>;
  readonly message: Option.Option<string>;
}

/** Forwards a boolean hook option as a long flag only when it is on. */
const switched = (on: boolean, flag: string): readonly string[] => {
  if (on) {
    return [`${FLAG_PREFIX}${flag}`];
  }
  return [];
};

/** Forwards an optional hook option as a long flag followed by its text when present. */
const valued = (value: Option.Option<string>, flag: string): readonly string[] =>
  Option.match(value, {
    onNone: (): readonly string[] => [],
    onSome: (text) => [`${FLAG_PREFIX}${flag}`, text],
  });

/** Arguments forwarded to the tool checks for the git hook options that were given. */
const hookArguments = (input: HookInput): readonly string[] => [
  ...switched(input.prepare, PREPARE),
  ...switched(input.staged, STAGED),
  ...switched(input.prePush, PRE_PUSH),
  ...valued(input.commitMsg, COMMIT_MSG),
  ...valued(input.message, MESSAGE),
];

/** Root action: writes the JSON report, runs the checks of the given hook, or runs everything. */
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

/**
 * Root command that runs every repository check and holds the subcommands.
 * @hime5 msch.cli.root-command
 */
const msch = Command.make("msch", rootFlags, checks).pipe(
  Command.withDescription("Runs every check against the repository"),
  Command.withSubcommands(SUBCOMMANDS),
);

/**
 * Entry point of the executable that runs the root command with the msch runtime.
 * @internal
 */
export const runMsch = (): void => {
  msch.pipe(Command.run({ version: manifest.version }), runCli("msch"));
};
