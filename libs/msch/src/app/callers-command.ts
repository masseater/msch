import { finished } from "@r_masseater/node-repo/github-workflow";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Config, Effect, FileSystem, Option, Schema, String as Str } from "effect";
import { Command } from "effect/cli";

import { surfaceProblems, textsUnder } from "#/features/check-surface-callers/index.ts";
import { consumersOf, listRepositories, remoteOf } from "#/features/publish-workspace/index.ts";
import { failWhenAny, reportProblems } from "#/shared/lib/output.ts";

/**
 * Exit code of a download that finished without error.
 * @hime5 msch.callers-command.success-code
 */
const SUCCESS = 0;

/**
 * Program asked for the URL of the repository's origin remote.
 * @hime5 msch.callers-command.remote-program
 */
const REMOTE = "git";

/**
 * Arguments that print the URL of the origin remote.
 * @hime5 msch.callers-command.remote-args
 */
const REMOTE_ARGS = ["remote", "get-url", "origin"];

/**
 * Local alias for the schema class factory, used to declare the error raised when repositories
 * cannot be listed.
 */
const taggedError = Schema.TaggedError;

/** @internal */
export class RepositoriesUnlisted extends taggedError<
  RepositoriesUnlisted,
  { readonly brand: unique symbol }
>()("RepositoriesUnlisted", { message: Schema.String }) {}

/**
 * Finds the owner/name of the current repository from the GitHub Actions variable or the origin
 * remote.
 * @internal
 */
export const ownRepository = Effect.fn("ownRepository")(function* ownRepository() {
  const given = yield* Config.option(Config.String("GITHUB_REPOSITORY"));
  if (Option.isSome(given)) {
    return given;
  }
  const remote = yield* finished({ command: REMOTE, args: REMOTE_ARGS });
  return remoteOf(Str.trim(remote.output));
});

/** Downloads another repository's tarball into a temporary directory and reads its source texts. */
const textsOf = Effect.fn("textsOf")(function* textsOf(fullName: string) {
  const fs = yield* FileSystem.FileSystem;
  const directory = yield* fs.makeTempDirectoryScoped({ prefix: "msch-callers-" });
  const fetched = yield* finished({
    command: "sh",
    args: [
      "-c",
      'gh api "repos/$1/tarball" | tar -xz --strip-components=1 -C "$2"',
      "sh",
      fullName,
      directory,
    ],
  });
  if (fetched.code !== SUCCESS) {
    return yield* RepositoriesUnlisted.make({ message: `${fullName} could not be downloaded` });
  }
  return yield* textsUnder(directory, fullName);
}, Effect.scoped);

/**
 * Collects the source texts of every other repository of the owner that may call the published
 * packages.
 */
const otherTexts = Effect.fn("otherTexts")(function* otherTexts() {
  const listed = yield* listRepositories(Option.none());
  const self = yield* ownRepository();
  if (Option.isNone(listed) || Option.isNone(self)) {
    return yield* RepositoriesUnlisted.make({
      message: "The repositories of the owner could not be listed, so no caller was looked up",
    });
  }
  const others = consumersOf(listed.value)(self.value);
  const texts = yield* Effect.forEach(others, ({ fullName }) => textsOf(fullName), {
    concurrency: 1,
  });
  return Arr.flatten(texts);
});

/**
 * Command handler that reports published exports, commands or flags that no other repository of the
 * owner uses.
 */
const callers = Effect.fn("callers")(function* callers() {
  const files = yield* RepositoryFiles;
  const root = files.resolve(".");
  const texts = yield* otherTexts();
  const found = yield* surfaceProblems(root, { reach: "published", callers: texts });
  const problems = sortProblems(found);
  yield* reportProblems(root, { problems, json: false });
  return yield* failWhenAny(problems.length);
});

/**
 * CLI command that finds what a published package offers but no repository of the owner calls.
 * @internal
 * @hime5 msch.callers-command.command
 */
export const callersCommand = Command.make("callers", {}, callers).pipe(
  Command.withDescription(
    "Reports what a published package exports or declares as a command or flag that no repository of the owner uses",
  ),
);
