import { outputOf, succeeds } from "@r_masseater/node-repo/github-workflow";
import { Array as Arr, Config, Effect, Option, String as Str } from "effect";

import { raiseBase } from "./bump.ts";
import { npmVersions } from "./existence.ts";
import { provenanceCommit } from "./provenance.ts";
import type { Version } from "./provenance.ts";

/** @hime5 msch.history.first-depth */
const FIRST_DEPTH = 64;

/** @hime5 msch.history.growth */
const GROWTH = 2;

/** @hime5 msch.history.lookup-concurrency */
const LOOKUP_CONCURRENCY = 4;

/** @hime5 msch.history.shallow */
const SHALLOW = "true";

/** @hime5 msch.history.auth-header */
const AUTH_HEADER = "http.https://github.com/.extraheader";

const git = (args: readonly string[]): ReturnType<typeof outputOf> =>
  outputOf({ command: "git", args });

/** @internal */
export const tagCommit = Effect.fn(function* tagCommit(tag: string) {
  const repository = yield* Config.String("GITHUB_REPOSITORY");
  return yield* outputOf({
    command: "gh",
    args: ["api", `repos/${repository}/commits/refs/tags/${tag}`, "--jq", ".sha"],
  }).pipe(
    Effect.asSome,
    Effect.orElseSucceed(() => Option.none<string>()),
  );
});

/** @internal */
export const releaseCommit = Effect.fn(function* releaseCommit(tag: string, published: Version) {
  const tagged = yield* tagCommit(tag);
  if (Option.isSome(tagged)) {
    return tagged;
  }
  const built = yield* provenanceCommit(published);
  if (Option.isSome(built)) {
    yield* Effect.logInfo(
      `${tag} is missing, so the npm provenance of ${published.name}@${published.version} gives its release commit ${built.value}`,
    );
  }
  return built;
});

const isMissing = (sha: string): ReturnType<typeof succeeds> =>
  succeeds({ command: "git", args: ["rev-parse", "--quiet", "--verify", `${sha}^{commit}`] }).pipe(
    Effect.map((found) => !found),
  );

const authEnv = Effect.fn(function* authEnv() {
  const token = yield* Config.String("GH_TOKEN");
  const basic = Buffer.from(`x-access-token:${token}`).toString("base64");
  return {
    GIT_CONFIG_COUNT: "1",
    GIT_CONFIG_KEY_0: AUTH_HEADER,
    GIT_CONFIG_VALUE_0: `AUTHORIZATION: basic ${basic}`,
  };
});

const deepen = Effect.fn(function* deepen(head: string, depth: number) {
  const env = yield* authEnv();
  yield* Effect.logInfo(`fetching ${depth} more commits before the shallow boundary`);
  yield* outputOf({
    command: "git",
    env,
    args: ["fetch", "--no-tags", "--filter=blob:none", `--deepen=${depth}`, "origin", head],
  });
});

/** @hime5 msch.history.is-shallow */
const isShallow = git(["rev-parse", "--is-shallow-repository"]).pipe(
  Effect.map((answer) => Str.trim(answer) === SHALLOW),
);

type Lookup = ReturnType<typeof succeeds>;

const missingOf = (
  commits: readonly string[],
): Effect.Effect<readonly string[], Effect.Error<Lookup>, Effect.Services<Lookup>> =>
  Effect.filter(commits, isMissing, { concurrency: LOOKUP_CONCURRENCY });

/** @internal */
export const rootCommit = Effect.fn(function* rootCommit(head: string) {
  if (yield* isShallow) {
    const env = yield* authEnv();
    yield* Effect.logInfo("fetching the whole history to find the first commit");
    yield* outputOf({
      command: "git",
      env,
      args: ["fetch", "--no-tags", "--filter=blob:none", "--unshallow", "origin", head],
    });
  }
  const root = yield* git(["rev-list", "--max-parents=0", "--max-count=1", head]);
  return Str.trim(root);
});

/** @internal */
export const reachCommits = Effect.fn(function* reachCommits(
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

/**
 * @hime5 msch.history.published-package
 * @internal
 */
export interface PublishedPackage {
  readonly directory: string;
  readonly name: string;
  readonly version: string;
}

/** @internal */
export const publishedBase = Effect.fn(function* publishedBase({
  directory,
  name,
  version,
}: PublishedPackage) {
  const published = yield* npmVersions(directory, name);
  return { base: raiseBase(version, published), out: Arr.contains(published, version) };
});
