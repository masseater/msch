import { run } from "@r_masseater/node-repo/process";
import { Array as Arr, Effect, String as Str } from "effect";
import type { ChildProcessSpawner } from "effect/process";

import { gitWithToken } from "./old-files.ts";

/** @hime5 msch.history.first-depth */
const FIRST_DEPTH = 64;

/** @hime5 msch.history.growth */
const GROWTH = 2;

/** @hime5 msch.history.lookup-concurrency */
const LOOKUP_CONCURRENCY = 4;

/** @hime5 msch.history.shallow */
const SHALLOW = "true";

const git = (args: readonly string[]): ReturnType<typeof run> => run("git", args);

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
