import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import {
  FixtureFiles,
  fixtureLayer,
  gitRepositoryWith,
} from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, ConfigProvider, DateTime, Effect, Option, Result, pipe } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import { TestClock } from "effect/testing";
import { expect } from "vite-plus/test";

import { missingVersions } from "./published-dependencies.ts";

/** @hime5 msch.test.landed-versions.identity */
const IDENTITY = ["-c", "user.name=msch", "-c", "user.email=msch@example.com"];

/** @hime5 msch.test.landed-versions.landed-at */
const LANDED_AT = DateTime.makeUnsafe("2026-01-05T00:00:00Z");

/** @hime5 msch.test.landed-versions.touched-at */
const TOUCHED_AT = DateTime.makeUnsafe("2026-01-08T00:00:00Z");

/** @hime5 msch.test.landed-versions.within-window */
const WITHIN_WINDOW = { hours: 1 };

/** @hime5 msch.test.landed-versions.after-window */
const AFTER_WINDOW = { hours: 3 };

/** @hime5 msch.test.landed-versions.package */
const PACKAGE = "libs/merged/package.json";

/** @hime5 msch.test.landed-versions.files */
const FILES = {
  [PACKAGE]: '{"name":"@example-org/merged","version":"0.2.0"}\n',
  "libs/user/package.json":
    '{"name":"@example-org/user","version":"1.0.0","dependencies":{"@example-org/merged":"workspace:*"}}\n',
};

/** @hime5 msch.test.landed-versions.unpublished */
const UNPUBLISHED = ["@example-org/merged@0.2.0"];

/** @hime5 msch.test.landed-versions.npm */
const npm = HttpClient.make((request) => {
  const answer = Response.json({ versions: { "0.1.0": {} } });
  return Effect.succeed(HttpClientResponse.fromWeb(request, answer));
});

const git = Effect.fn(function* git(root: string, args: readonly string[]) {
  const files = yield* RepositoryFiles;
  const output = yield* files.gitOutput(root, [...IDENTITY, ...args]);
  return Option.getOrThrowWith(output, () => new Error(`git ${Arr.join(args, " ")} failed`));
});

const commitAllAt = Effect.fn(function* commitAllAt(root: string, at: DateTime.Utc) {
  yield* git(root, ["add", "-A"]);
  yield* git(root, ["commit", "-qm", "change", `--date=${DateTime.formatIso(at)}`]);
});

/** @hime5 msch.test.landed-versions.landed-repository */
const landedRepository = Effect.gen(function* landedRepository() {
  const fixtures = yield* FixtureFiles;
  const root = yield* gitRepositoryWith(FILES);
  yield* git(root, ["checkout", "-qb", "main"]);
  yield* commitAllAt(root, LANDED_AT);
  yield* fixtures.writeFile(
    `${root}/${PACKAGE}`,
    '{"name":"@example-org/merged","version":"0.2.0","type":"module"}\n',
  );
  yield* commitAllAt(root, TOUCHED_AT);
  yield* git(root, ["rebase", "-q", "--root", "--committer-date-is-author-date"]);
  return root;
});

const cloneOf = Effect.fn(function* cloneOf(root: string, options: readonly string[]) {
  const fixtures = yield* FixtureFiles;
  const directory = yield* fixtures.makeTempDirectory;
  yield* git(directory, ["clone", "-q", ...options, `file://${root}`, "clone"]);
  return `${directory}/clone`;
});

const reportedAt = Effect.fn(function* reportedAt(root: string, now: DateTime.Utc) {
  yield* pipe(now, DateTime.toEpochMillis, TestClock.setTime);
  const found = yield* missingVersions(root, "landed").pipe(
    Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({})),
    Effect.provideService(HttpClient.HttpClient, npm),
  );
  return pipe(
    found,
    Arr.map(({ dependency }) => dependency),
  );
});

/** @hime5 msch.test.landed-versions.counts-from-the-version */
const countsFromTheVersion = Effect.gen(function* countsFromTheVersion() {
  const repository = yield* landedRepository;
  const root = yield* cloneOf(repository, []);
  const justLanded = yield* reportedAt(root, DateTime.add(LANDED_AT, WITHIN_WINDOW));
  const justTouched = yield* reportedAt(root, DateTime.add(TOUCHED_AT, WITHIN_WINDOW));

  expect({ justLanded, justTouched }).toStrictEqual({ justLanded: [], justTouched: UNPUBLISHED });
});

/** @hime5 msch.test.landed-versions.refuses-a-cut-history */
const refusesAHistoryThatIsCutOff = Effect.gen(function* refusesAHistoryThatIsCutOff() {
  const repository = yield* landedRepository;
  const root = yield* cloneOf(repository, ["--depth", "1"]);
  const reached = yield* reportedAt(root, DateTime.add(TOUCHED_AT, AFTER_WINDOW));
  const cutOff = yield* reportedAt(root, DateTime.add(TOUCHED_AT, WITHIN_WINDOW)).pipe(
    Effect.mapError(({ message }) => message),
    Effect.result,
  );

  expect(reached).toStrictEqual(UNPUBLISHED);
  expect(Result.getFailure(cutOff)).toStrictEqual(
    Option.some(
      "this checkout is shallow and has no commit of origin/main from more than two hours ago, so nothing tells how long a version has been there. Run git fetch --unshallow origin, or check out with a larger fetch-depth.",
    ),
  );
});

/** @hime5 msch.test.landed-versions.asks-for-nothing */
const asksForNothing = Effect.gen(function* asksForNothing() {
  const repository = yield* gitRepositoryWith({
    "apps/site/package.json": '{"name":"@example-org/site","version":"1.0.0","private":true}\n',
  });
  yield* git(repository, ["checkout", "-qb", "main"]);
  yield* commitAllAt(repository, LANDED_AT);
  const root = yield* cloneOf(repository, ["--depth", "1"]);
  const reported = yield* reportedAt(root, LANDED_AT);

  expect(reported).toStrictEqual([]);
});

layer(fixtureLayer)("landed versions", (it) => {
  it.effect(
    "report a version two hours after it landed, however often its package changed since",
    () => countsFromTheVersion,
  );

  it.effect(
    "fail in a shallow clone that does not reach back two hours",
    () => refusesAHistoryThatIsCutOff,
  );

  it.effect(
    "pass in a shallow clone where no package waits for another one of the repository",
    () => asksForNothing,
  );
});
