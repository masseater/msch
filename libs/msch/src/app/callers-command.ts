import { finished } from "@r_masseater/masseater-utils/github-workflow";
import { Array as Arr, Config, Effect, FileSystem, Option, Schema, String as Str } from "effect";
import { Command } from "effect/cli";

import { surfaceProblems, textsUnder } from "#/features/check-surface-callers/index.ts";
import { consumersOf, listRepositories, remoteOf } from "#/features/publish-workspace/index.ts";
import { sortProblems } from "#/shared/lib/problem.ts";
import { RepositoryFiles } from "#/shared/lib/repository-files.ts";

import { jsonFlag } from "./json-flag.ts";
import { failWhenAny, reportProblems } from "./output.ts";

const SUCCESS = 0;
const REMOTE = "git";
const REMOTE_ARGS = ["remote", "get-url", "origin"];

const taggedError = Schema.TaggedError;

/** @internal */
export class RepositoriesUnlisted extends taggedError<
  RepositoriesUnlisted,
  { readonly brand: unique symbol }
>()("RepositoriesUnlisted", { message: Schema.String }) {}

/** @internal */
export const ownRepository = Effect.fn("ownRepository")(function* ownRepository() {
  const given = yield* Config.option(Config.String("GITHUB_REPOSITORY"));
  if (Option.isSome(given)) {
    return given;
  }
  const remote = yield* finished({ command: REMOTE, args: REMOTE_ARGS });
  return remoteOf(Str.trim(remote.output));
});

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

const callers = Effect.fn("callers")(function* callers(input: { readonly json: boolean }) {
  const files = yield* RepositoryFiles;
  const root = files.resolve(".");
  const texts = yield* otherTexts();
  const found = yield* surfaceProblems(root, { reach: "published", callers: texts });
  const problems = sortProblems(found);
  yield* reportProblems(root, { problems, json: input.json });
  return yield* failWhenAny(problems.length);
});

/** @internal */
export const callersCommand = Command.make("callers", { json: jsonFlag }, callers).pipe(
  Command.withDescription(
    "Reports what a published package exports or declares as a command or flag that no repository of the owner uses",
  ),
);
