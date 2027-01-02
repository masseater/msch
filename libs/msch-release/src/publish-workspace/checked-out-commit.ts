import { run } from "@r_masseater/node-repo/process";
import { Config, Effect, Option, pipe, String as Str } from "effect";

/**
 * @hime5 msch.checked-out-commit.found
 * @internal
 */
export const checkedOutCommit = Effect.gen(function* findCheckedOutCommit() {
  const planned = yield* Config.option(Config.String("GITHUB_SHA"));
  const commit = pipe(planned, Option.filter(Str.isNonEmpty));
  if (Option.isSome(commit)) {
    return commit.value;
  }
  return yield* run("git", ["rev-parse", "HEAD"]);
});
