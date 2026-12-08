import { outputOf, succeeds } from "@r_masseater/node-repo/github-workflow";
import { Array as Arr, Config, Effect, Option, String as Str } from "effect";

/** @hime5 msch.history.first-depth Commits fetched in the first deepening of a shallow clone when a release tag's commit is missing. */
const FIRST_DEPTH = 64;

/** @hime5 msch.history.growth Factor by which each further deepening of a shallow clone fetches more commits than the last. */
const GROWTH = 2;

/** @hime5 msch.history.lookup-concurrency How many commits are checked at once for presence in the local clone. */
const LOOKUP_CONCURRENCY = 4;

/** @hime5 msch.history.shallow Answer git gives when the clone is shallow and can still be deepened. */
const SHALLOW = "true";

/** @hime5 msch.history.auth-header Git config key for the extra HTTP header sent to GitHub, through which the token authenticates the fetch. */
const AUTH_HEADER = "http.https://github.com/.extraheader";

const git = (args: readonly string[]): ReturnType<typeof outputOf> =>
  outputOf({ command: "git", args });

/** @internal */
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

const isMissing = (sha: string): ReturnType<typeof succeeds> =>
  succeeds({ command: "git", args: ["rev-parse", "--quiet", "--verify", `${sha}^{commit}`] }).pipe(
    Effect.map((found) => !found),
  );

const authEnv = Effect.fn("publish.authEnv")(function* authEnv() {
  const token = yield* Config.String("GH_TOKEN");
  const basic = Buffer.from(`x-access-token:${token}`).toString("base64");
  return {
    GIT_CONFIG_COUNT: "1",
    GIT_CONFIG_KEY_0: AUTH_HEADER,
    GIT_CONFIG_VALUE_0: `AUTHORIZATION: basic ${basic}`,
  };
});

const deepen = Effect.fn("publish.deepen")(function* deepen(head: string, depth: number) {
  const env = yield* authEnv();
  yield* Effect.logInfo(`fetching ${depth} more commits before the shallow boundary`);
  yield* outputOf({
    command: "git",
    env,
    args: ["fetch", "--no-tags", "--filter=blob:none", `--deepen=${depth}`, "origin", head],
  });
});

/** @hime5 msch.history.is-shallow Asks git whether the clone is shallow, which decides whether missing commits can still be fetched. */
const isShallow = git(["rev-parse", "--is-shallow-repository"]).pipe(
  Effect.map((answer) => Str.trim(answer) === SHALLOW),
);

type Lookup = ReturnType<typeof succeeds>;

const missingOf = (
  commits: readonly string[],
): Effect.Effect<readonly string[], Effect.Error<Lookup>, Effect.Services<Lookup>> =>
  Effect.filter(commits, isMissing, { concurrency: LOOKUP_CONCURRENCY });

/** @internal */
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
