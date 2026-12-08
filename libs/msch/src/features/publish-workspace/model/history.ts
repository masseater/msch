import { outputOf, succeeds } from "@r_masseater/node-repo/github-workflow";
import { Array as Arr, Config, Effect, Option, String as Str } from "effect";

/**
 * Commits fetched in the first deepening of a shallow clone when a release tag's commit is missing.
 * @hime5 msch.history.first-depth
 */
const FIRST_DEPTH = 64;

/**
 * Factor by which each further deepening of a shallow clone fetches more commits than the last.
 * @hime5 msch.history.growth
 */
const GROWTH = 2;

/**
 * How many commits are checked at once for presence in the local clone.
 * @hime5 msch.history.lookup-concurrency
 */
const LOOKUP_CONCURRENCY = 4;

/**
 * Answer git gives when the clone is shallow and can still be deepened.
 * @hime5 msch.history.shallow
 */
const SHALLOW = "true";

/**
 * Git config key for the extra HTTP header sent to GitHub, through which the token authenticates
 * the fetch.
 * @hime5 msch.history.auth-header
 */
const AUTH_HEADER = "http.https://github.com/.extraheader";

/** Runs a git command in the repository and returns its output. */
const git = (args: readonly string[]): ReturnType<typeof outputOf> =>
  outputOf({ command: "git", args });

/**
 * Asks GitHub which commit a release tag points at, giving nothing when the tag does not exist so
 * the version counts as unpublished.
 * @internal
 */
export const tagCommit = Effect.fn("publish.tagCommit")(function* tagCommit(tag: string) {
  const repository = yield* Config.String("GITHUB_REPOSITORY");
  return yield* outputOf({
    command: "gh",
    args: ["api", `repos/${repository}/commits/refs/tags/${tag}`, "--jq", ".sha"],
  }).pipe(
    Effect.asSome,
    Effect.orElseSucceed(() => Option.none<string>()),
  );
});

/** Tells whether a commit is absent from the local clone. */
const isMissing = (sha: string): ReturnType<typeof succeeds> =>
  succeeds({ command: "git", args: ["cat-file", "-e", `${sha}^{commit}`] }).pipe(
    Effect.map((found) => !found),
  );

/**
 * Builds environment variables that pass the GitHub token to git as a basic authorization header
 * without writing it to the git config.
 */
const authEnv = Effect.fn("publish.authEnv")(function* authEnv() {
  const token = yield* Config.String("GH_TOKEN");
  const basic = Buffer.from(`x-access-token:${token}`).toString("base64");
  return {
    GIT_CONFIG_COUNT: "1",
    GIT_CONFIG_KEY_0: AUTH_HEADER,
    GIT_CONFIG_VALUE_0: `AUTHORIZATION: basic ${basic}`,
  };
});

/**
 * Fetches more history behind the shallow boundary of a CI clone, without tags or file contents.
 */
const deepen = Effect.fn("publish.deepen")(function* deepen(head: string, depth: number) {
  const env = yield* authEnv();
  yield* Effect.logInfo(`fetching ${depth} more commits before the shallow boundary`);
  yield* outputOf({
    command: "git",
    env,
    args: ["fetch", "--no-tags", "--filter=blob:none", `--deepen=${depth}`, "origin", head],
  });
});

/**
 * Asks git whether the clone is shallow, which decides whether missing commits can still be
 * fetched.
 * @hime5 msch.history.is-shallow
 */
const isShallow = git(["rev-parse", "--is-shallow-repository"]).pipe(
  Effect.map((answer) => Str.trim(answer) === SHALLOW),
);

/** Effect that checks one commit, whose error and service types the batch check reuses. */
type Lookup = ReturnType<typeof succeeds>;

/** Keeps the commits that the local clone does not have yet. */
const missingOf = (
  commits: readonly string[],
): Effect.Effect<readonly string[], Effect.Error<Lookup>, Effect.Services<Lookup>> =>
  Effect.filter(commits, isMissing, { concurrency: LOOKUP_CONCURRENCY });

/**
 * Deepens a shallow clone, doubling the depth each time, until every release tag commit is present
 * so git log can start from it.
 * @internal
 */
export const reachCommits = Effect.fn("publish.reachCommits")(function* reachCommits(
  head: string,
  commits: readonly string[],
) {
  let missing = yield* missingOf(Arr.dedupe(commits));
  for (let depth = FIRST_DEPTH; Arr.isReadonlyArrayNonEmpty(missing); depth *= GROWTH) {
    if (!(yield* isShallow)) {
      return;
    }
    yield* deepen(head, depth);
    missing = yield* missingOf(missing);
  }
});
