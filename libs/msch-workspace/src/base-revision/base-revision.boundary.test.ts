import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import {
  FixtureFiles,
  fixtureLayer,
  gitRepositoryWith,
} from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, ConfigProvider, Effect, Option, Result, String as Str, pipe } from "effect";
import { expect } from "vite-plus/test";

import { baseRevision, comparedBase } from "./base-revision.ts";

/** @hime5 msch.test.base-revision.unknown-commit */
const UNKNOWN_COMMIT = "0123456789012345678901234567890123456789";

/** @hime5 msch.test.base-revision.identity */
const IDENTITY = ["-c", "user.name=msch", "-c", "user.email=msch@example.com"];

/** @hime5 msch.test.base-revision.fetch-main */
const FETCH_MAIN = ["fetch", "-q", "origin", "main:refs/remotes/origin/main"];

const git = Effect.fn(function* git(root: string, args: readonly string[]) {
  const files = yield* RepositoryFiles;
  const output = yield* files.gitOutput(root, args);
  return pipe(
    Option.getOrThrowWith(output, () => new Error(`git ${Arr.join(args, " ")} failed`)),
    Str.trim,
  );
});

const committed = Effect.fn(function* committed(root: string, subject: string) {
  yield* git(root, [...IDENTITY, "commit", "-q", "--allow-empty", "-m", subject]);
  return yield* git(root, ["rev-parse", "HEAD"]);
});

const branchedRepository = Effect.fn(function* branchedRepository(defaultBranch: string) {
  const root = yield* gitRepositoryWith({ "a.txt": "a\n" });
  yield* git(root, ["checkout", "-q", "-B", defaultBranch]);
  const shared = yield* committed(root, "shared");
  yield* git(root, ["checkout", "-q", "-b", "topic"]);
  const topic = yield* committed(root, "topic");
  yield* git(root, ["checkout", "-q", defaultBranch]);
  yield* committed(root, "ahead");
  return { url: `file://${root}`, shared, topic };
});

const cloned = Effect.fn(function* cloned(url: string, options: readonly string[]) {
  const fixtures = yield* FixtureFiles;
  const files = yield* RepositoryFiles;
  const directory = yield* fixtures.makeTempDirectory;
  yield* git(directory, ["clone", "-q", ...options, url, "clone"]);
  return files.join(directory, "clone");
});

const comparedIn = (
  root: string,
  environment: Readonly<Record<string, string>> = {},
): Effect.Effect<Option.Option<string>, string, RepositoryFiles> =>
  baseRevision(root).pipe(
    Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown(environment)),
    Effect.mapError(({ message }) => message),
  );

/** @hime5 msch.test.base-revision.finds-shared-commit */
const findsTheSharedCommit = Effect.gen(function* findsTheSharedCommit() {
  const main = yield* branchedRepository("main");
  const trunk = yield* branchedRepository("trunk");
  const ofMain = yield* cloned(main.url, ["--branch", "topic"]);
  const ofTrunk = yield* cloned(trunk.url, ["--branch", "topic"]);
  const found = yield* Effect.all(
    {
      originMain: comparedIn(ofMain),
      emptyBase: comparedIn(ofMain, { VPA_BASE: "" }),
      givenBase: comparedIn(ofMain, { VPA_BASE: "HEAD" }),
      otherDefaultBranch: comparedIn(ofTrunk),
    },
    { concurrency: "unbounded" },
  );

  expect(found).toStrictEqual({
    originMain: Option.some(main.shared),
    emptyBase: Option.some(main.shared),
    givenBase: Option.some(main.topic),
    otherDefaultBranch: Option.some(trunk.shared),
  });
});

/** @hime5 msch.test.base-revision.nothing-pushed */
const hasNothingToCompareBeforeTheFirstPush = Effect.gen(function* beforeTheFirstPush() {
  const fixtures = yield* FixtureFiles;
  const local = yield* gitRepositoryWith({ "a.txt": "a\n" });
  yield* fixtures.commit(local);
  const withRemote = yield* gitRepositoryWith({ "a.txt": "a\n" });
  yield* fixtures.commit(withRemote);
  yield* fixtures.setOrigin(withRemote, "https://example.com/new.git");
  const found = yield* Effect.forEach([local, withRemote], (root) => comparedIn(root), {
    concurrency: "unbounded",
  });

  expect(found).toStrictEqual([Option.none(), Option.none()]);
});

/** @hime5 msch.test.base-revision.refuses-unknown-base */
const refusesABaseItCannotFind = Effect.gen(function* refusesABaseItCannotFind() {
  const { url } = yield* branchedRepository("main");
  const root = yield* cloned(url, ["--branch", "topic"]);
  const refused = yield* Effect.flip(comparedIn(root, { VPA_BASE: UNKNOWN_COMMIT }));

  expect(refused).toContain(`VPA_BASE is ${UNKNOWN_COMMIT}`);
});

/** @hime5 msch.test.base-revision.refuses-partial-clones */
const refusesClonesWithoutTheSharedCommit = Effect.gen(function* refusesPartialClones() {
  const { url, shared } = yield* branchedRepository("main");
  const single = yield* cloned(url, ["--single-branch", "--branch", "topic"]);
  const shallow = yield* cloned(url, ["--depth", "1", "--no-single-branch", "--branch", "topic"]);
  const refused = yield* Effect.forEach(
    [single, shallow],
    (root) => Effect.result(comparedIn(root)),
    { concurrency: "unbounded" },
  );
  yield* git(single, FETCH_MAIN);
  yield* git(shallow, ["fetch", "-q", "--unshallow", "origin"]);
  const repaired = yield* Effect.forEach([single, shallow], (root) => comparedIn(root), {
    concurrency: "unbounded",
  });

  expect(pipe(refused, Arr.map(Result.isFailure))).toStrictEqual([true, true]);
  expect(repaired).toStrictEqual([Option.some(shared), Option.some(shared)]);
});

/** @hime5 msch.test.base-revision.names-the-base */
const namesTheBaseItCompares = Effect.gen(function* namesTheBaseItCompares() {
  const { url } = yield* branchedRepository("trunk");
  const root = yield* cloned(url, ["--branch", "topic"]);
  const base = yield* comparedBase(root).pipe(
    Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({})),
  );

  expect(
    pipe(
      base,
      Option.map(({ name }) => name),
    ),
  ).toStrictEqual(Option.some("origin/HEAD"));
});

layer(fixtureLayer)("base revision", (it) => {
  it.effect(
    "finds the commit that HEAD shares with VPA_BASE, origin/main or the default branch of origin",
    () => findsTheSharedCommit,
  );

  it.effect(
    "has nothing to compare with before the first push",
    () => hasNothingToCompareBeforeTheFirstPush,
  );

  it.effect("fails when VPA_BASE names a commit that is not there", () => refusesABaseItCannotFind);

  it.effect(
    "fails in a clone that lacks the commit shared with main until it is fetched",
    () => refusesClonesWithoutTheSharedCommit,
  );

  it.effect("names the branch it found the commit through", () => namesTheBaseItCompares);
});
