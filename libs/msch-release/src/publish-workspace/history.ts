import { run } from "@r_masseater/node-repo/process";
import { Array as Arr, Effect, Option, String as Str } from "effect";
import type { ChildProcessSpawner } from "effect/process";

import { raiseBase, releaseBefore } from "./bump.ts";
import { npmVersions } from "./npm-lookup.ts";
import type { Version } from "./npm-lookup.ts";
import { gitWithToken } from "./old-files.ts";
import { builtCommit } from "./provenance.ts";
import { tagCommit } from "./tags.ts";
import type { Tags } from "./tags.ts";

/** @hime5 msch.history.first-depth */
const FIRST_DEPTH = 64;

/** @hime5 msch.history.growth */
const GROWTH = 2;

/** @hime5 msch.history.lookup-concurrency */
const LOOKUP_CONCURRENCY = 4;

/** @hime5 msch.history.shallow */
const SHALLOW = "true";

const git = (args: readonly string[]): ReturnType<typeof run> => run("git", args);

/** @internal */
export const releaseCommit = Effect.fn(function* releaseCommit(
  tags: Tags,
  tag: string,
  published: Version,
) {
  const tagged = yield* tagCommit(tags, tag);
  if (Option.isSome(tagged)) {
    return tagged;
  }
  const built = yield* builtCommit(published);
  if (Option.isSome(built)) {
    yield* Effect.logInfo(
      `${tag} is missing, so the npm provenance of ${published.name}@${published.version} gives its release commit ${built.value}`,
    );
  }
  return built;
});

const rootsAfter = (sha: string, head: string): ReturnType<typeof run> =>
  git(["rev-list", "--max-parents=0", "--max-count=1", `${sha}..${head}`]);

const isCutOff =
  (head: string) =>
  (sha: string): Effect.Effect<boolean, never, ChildProcessSpawner.ChildProcessSpawner> =>
    git(["merge-base", "--is-ancestor", sha, head]).pipe(
      Effect.andThen(() => rootsAfter(sha, head)),
      Effect.match({ onFailure: () => true, onSuccess: Str.isNonEmpty }),
    );

const fetchHistory = (head: string, reach: string): ReturnType<typeof gitWithToken> =>
  gitWithToken(["fetch", "--no-tags", "--filter=blob:none", reach, "origin", head]);

const deepen = Effect.fn(function* deepen(head: string, depth: number) {
  yield* Effect.logInfo(`fetching ${depth} more commits before the shallow boundary`);
  yield* fetchHistory(head, `--deepen=${depth}`);
});

/** @hime5 msch.history.is-shallow */
const isShallow = git(["rev-parse", "--is-shallow-repository"]).pipe(
  Effect.map((answer) => answer === SHALLOW),
);

const cutOffOf = (
  head: string,
  commits: readonly string[],
): Effect.Effect<readonly string[], never, ChildProcessSpawner.ChildProcessSpawner> =>
  Effect.filter(commits, isCutOff(head), { concurrency: LOOKUP_CONCURRENCY });

/** @internal */
export const rootCommit = Effect.fn(function* rootCommit(head: string) {
  if (yield* isShallow) {
    yield* Effect.logInfo("fetching the whole history to find the first commit");
    yield* fetchHistory(head, "--unshallow");
  }
  return yield* git(["rev-list", "--max-parents=0", "--max-count=1", head]);
});

/** @internal */
export const reachCommits = Effect.fn(function* reachCommits(
  head: string,
  commits: readonly string[],
) {
  let cutOff = yield* cutOffOf(head, Arr.dedupe(commits));
  for (let depth = FIRST_DEPTH; Arr.isReadonlyArrayNonEmpty(cutOff); depth *= GROWTH) {
    if (!(yield* isShallow)) {
      return;
    }
    yield* deepen(head, depth);
    cutOff = yield* cutOffOf(head, cutOff);
  }
});

/** @internal */
export const publishedBase = Effect.fn(function* publishedBase({ name, version }: Version) {
  const published = yield* npmVersions(name);
  return {
    base: raiseBase(version, published),
    previous: releaseBefore(version, published),
    out: Arr.contains(published, version),
  };
});
