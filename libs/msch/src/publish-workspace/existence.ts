import { run } from "@r_masseater/node-repo/process";
import { Array as Arr, Config, Effect, Option, Schema, String as Str, pipe } from "effect";

import { PUBLIC_REGISTRY } from "#/registries.ts";

type RunFailure = Effect.Error<ReturnType<typeof run>>;

/**
 * @hime5 msch.existence.registry-flags
 * @internal
 */
export const REGISTRY_FLAGS = ["--registry", PUBLIC_REGISTRY] as const;

/** @hime5 msch.existence.npm-not-found */
const NPM_NOT_FOUND = "E404";

/** @hime5 msch.existence.http-not-found-text */
const HTTP_NOT_FOUND_TEXT = "404";

/** @hime5 msch.existence.http-not-found-code */
const HTTP_NOT_FOUND_CODE = 404;

/** @hime5 msch.existence.npm-error */
const NpmError = Schema.fromJsonString(
  Schema.Struct({ error: Schema.Struct({ code: Schema.String }) }),
);

/** @hime5 msch.existence.npm-versions */
const NpmVersions = Schema.fromJsonString(
  Schema.Union([Schema.Array(Schema.String), Schema.String]),
);

/** @hime5 msch.existence.github-error */
const GitHubError = Schema.fromJsonString(
  Schema.Struct({ status: Schema.Union([Schema.String, Schema.Finite]) }),
);

const decodeNpmError = Schema.decodeOption(NpmError);

const decodeNpmVersions = Schema.decodeOption(NpmVersions);

const decodeGitHubError = Schema.decodeOption(GitHubError);

const taggedError = Schema.TaggedError;

/** @internal */
export class ExistenceCheckFailed extends taggedError<
  ExistenceCheckFailed,
  { readonly brand: unique symbol }
>()("ExistenceCheckFailed", { message: Schema.String }) {}

const isNpmNotFound = (stdout: string): boolean =>
  Option.exists(decodeNpmError(stdout), ({ error }) => error.code === NPM_NOT_FOUND);

const isGitHubNotFound = (stdout: string): boolean =>
  Option.exists(
    decodeGitHubError(stdout),
    ({ status }) => status === HTTP_NOT_FOUND_TEXT || status === HTTP_NOT_FOUND_CODE,
  );

const unlessNotFound =
  (isNotFound: (stdout: string) => boolean) =>
  ({ output, message }: RunFailure): Effect.Effect<Option.Option<string>, ExistenceCheckFailed> => {
    if (isNotFound(output)) {
      return Effect.succeedNone;
    }
    return Effect.fail(ExistenceCheckFailed.make({ message }));
  };

/** @internal */
export const npmView = Effect.fn(function* npmView(
  directory: string,
  [spec, field]: readonly [string, string],
) {
  const printed = yield* run("npm", ["view", spec, field, "--json", ...REGISTRY_FLAGS], {
    cwd: directory,
  }).pipe(Effect.asSome, Effect.catch(unlessNotFound(isNpmNotFound)));
  const answer = pipe(printed, Option.filter(Str.isNonEmpty));
  if (Option.isNone(answer)) {
    return [];
  }
  return yield* pipe(
    decodeNpmVersions(answer.value),
    Option.map(Arr.ensure),
    Effect.fromOption,
    Effect.mapError(() =>
      ExistenceCheckFailed.make({
        message: `npm view ${spec} ${field} printed neither a version nor versions: ${answer.value}`,
      }),
    ),
  );
});

/** @internal */
export const npmVersions = (directory: string, name: string): ReturnType<typeof npmView> =>
  npmView(directory, [name, "versions"]);

/** @internal */
export const ghApiLookup = Effect.fn(function* ghApiLookup(endpoint: string) {
  return yield* run("gh", ["api", endpoint]).pipe(
    Effect.asSome,
    Effect.catch(unlessNotFound(isGitHubNotFound)),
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
