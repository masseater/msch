import { surfaceProblems, textsUnder } from "@r_masseater/msch-checks/check-surface-callers";
import {
  consumersOf,
  listRepositories,
  remoteOf,
} from "@r_masseater/msch-release/publish-workspace";
import { failWhenAny, reportProblems } from "@r_masseater/msch-workspace/output";
import { run } from "@r_masseater/node-repo/process";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Config, Effect, FileSystem, Option, Schema } from "effect";

/** @hime5 msch.callers.remote-program */
const REMOTE = "git";

/** @hime5 msch.callers.download */
const DOWNLOAD = 'gh api "repos/$1/tarball" | tar -xz --strip-components=1 -C "$2"';

/** @hime5 msch.callers.remote-args */
const REMOTE_ARGS = ["remote", "get-url", "origin"];

const taggedError = Schema.TaggedError;

/** @internal */
export class RepositoriesUnlisted extends taggedError<
  RepositoriesUnlisted,
  { readonly brand: unique symbol }
>()("RepositoriesUnlisted", { message: Schema.String }) {}

/** @internal */
export const ownRepository = Effect.fn(function* ownRepository() {
  const given = yield* Config.option(Config.String("GITHUB_REPOSITORY"));
  if (Option.isSome(given)) {
    return given;
  }
  const remote = yield* run(REMOTE, REMOTE_ARGS);
  return remoteOf(remote);
});

const textsOf = Effect.fn(function* textsOf(fullName: string) {
  const fs = yield* FileSystem.FileSystem;
  const directory = yield* fs.makeTempDirectoryScoped({ prefix: "msch-callers-" });
  yield* run("sh", ["-c", DOWNLOAD, "sh", fullName, directory]).pipe(
    Effect.mapError(({ message }) =>
      RepositoriesUnlisted.make({ message: `${fullName} could not be downloaded: ${message}` }),
    ),
  );
  return yield* textsUnder(directory, fullName);
}, Effect.scoped);

const otherTexts = Effect.fn(function* otherTexts() {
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

/** @internal */
export const callers = Effect.fn(function* callers() {
  const files = yield* RepositoryFiles;
  const root = files.resolve(".");
  const texts = yield* otherTexts();
  const found = yield* surfaceProblems(root, { reach: "published", callers: texts });
  const problems = sortProblems(found);
  yield* reportProblems(root, { problems, json: false });
  return yield* failWhenAny(problems.length);
});
