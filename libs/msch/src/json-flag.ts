import { Flag } from "effect/cli";

/**
 * @hime5 msch.json-flag.json
 * @internal
 */
export const jsonFlag = Flag.Boolean("json").pipe(
  Flag.withDescription("Prints the result as JSON"),
  Flag.withDefault(false),
);

/**
 * @hime5 msch.json-flag.root-flags
 * @internal
 */
export const rootFlags = {
  json: jsonFlag,
  history: Flag.Boolean("history").pipe(
    Flag.withDescription("Compares the repository with its history too, as msch history does"),
    Flag.withDefault(true),
  ),
  prepare: Flag.Boolean("prepare").pipe(
    Flag.withDescription("Installs the skills and tools in vite.config.ts (prepare)"),
    Flag.withDefault(false),
  ),
  staged: Flag.Boolean("staged").pipe(
    Flag.withDescription("Scans the staged changes for secrets (pre-commit)"),
    Flag.withDefault(false),
  ),
  prePush: Flag.Boolean("pre-push").pipe(
    Flag.withDescription("Refuses to push a ref other than the checked-out commit (pre-push)"),
    Flag.withDefault(false),
  ),
  commitMsg: Flag.String("commit-msg").pipe(
    Flag.withDescription("Lints the commit message in this file (commit-msg)"),
    Flag.optional,
  ),
  message: Flag.String("message").pipe(Flag.withDescription("Lints this message"), Flag.optional),
};
