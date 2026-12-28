import { PUBLIC_REGISTRY } from "@r_masseater/msch-vocabulary";
import { run } from "@r_masseater/node-repo/process";
import { Config, Effect, Option, Schema, String as Str, pipe } from "effect";

type RunFailure = Effect.Error<ReturnType<typeof run>>;

/**
 * @hime5 msch.existence.registry-flags
 * @internal
 */
export const REGISTRY_FLAGS: readonly string[] = ["--registry", PUBLIC_REGISTRY];

/** @hime5 msch.existence.http-not-found-text */
const HTTP_NOT_FOUND_TEXT = "404";

/** @hime5 msch.existence.http-not-found-code */
const HTTP_NOT_FOUND_CODE = 404;

/** @hime5 msch.existence.github-error */
const GitHubError = Schema.fromJsonString(
  Schema.Struct({ status: Schema.Union([Schema.String, Schema.Finite]) }),
);

const decodeGitHubError = Schema.decodeOption(GitHubError);

const taggedError = Schema.TaggedError;

/** @internal */
export class ExistenceCheckFailed extends taggedError<
  ExistenceCheckFailed,
  { readonly brand: unique symbol }
>()("ExistenceCheckFailed", { message: Schema.String }) {}

const isGitHubNotFound = (stdout: string): boolean =>
  Option.exists(
    decodeGitHubError(stdout),
    ({ status }) => status === HTTP_NOT_FOUND_TEXT || status === HTTP_NOT_FOUND_CODE,
  );

const unlessNotFound = ({
  output,
  message,
}: RunFailure): Effect.Effect<Option.Option<string>, ExistenceCheckFailed> => {
  if (isGitHubNotFound(output)) {
    return Effect.succeedNone;
  }
  return Effect.fail(ExistenceCheckFailed.make({ message }));
};

/** @internal */
export const ghApiLookup = Effect.fn(function* ghApiLookup(
  endpoint: string,
  flags: readonly string[] = [],
) {
  return yield* run("gh", ["api", endpoint, ...flags]).pipe(
    Effect.asSome,
    Effect.catch(unlessNotFound),
  );
});

/** @internal */
export const ghApiExists = Effect.fn(function* ghApiExists(endpoint: string) {
  return yield* ghApiLookup(endpoint).pipe(Effect.map(Option.isSome));
});

/**
 * @hime5 msch.existence.repository-of
 * @internal
 */
export const repositoryOf = Effect.gen(function* resolveRepository() {
  const configured = yield* Config.option(Config.String("GITHUB_REPOSITORY"));
  const repository = pipe(configured, Option.filter(Str.isNonEmpty));
  if (Option.isSome(repository)) {
    return repository.value;
  }
  return yield* run("gh", ["repo", "view", "--json", "nameWithOwner", "--jq", ".nameWithOwner"]);
});
