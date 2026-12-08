import { finished } from "@r_masseater/node-repo/github-workflow";
import type { CommandFailed } from "@r_masseater/node-repo/github-workflow";
import { Array as Arr, Effect, Option, Schema, String as Str, pipe } from "effect";
import type { PlatformError } from "effect";
import type { ChildProcessSpawner } from "effect/process";

/**
 * Result of running gh, which needs a process spawner and may fail to start or exit badly.
 * @internal
 */
export type Spawned<Success> = Effect.Effect<
  Success,
  CommandFailed | PlatformError.PlatformError,
  ChildProcessSpawner.ChildProcessSpawner
>;

/**
 * GitHub CLI executable used to query repositories.
 * @hime5 msch.consumer-repositories.gh-command
 */
const GH = "gh";

/**
 * Exit code of a gh call whose output can be used.
 * @hime5 msch.consumer-repositories.success-code
 */
const SUCCESS = 0;

/**
 * Header asking the GitHub contents API for the raw file instead of base64 JSON.
 * @hime5 msch.consumer-repositories.raw-accept-header
 */
const READ_RAW = "Accept: application/vnd.github.raw+json";

/**
 * Files of a repository read to see whether it depends on the published packages.
 * @hime5 msch.consumer-repositories.manifests
 */
const MANIFESTS = ["package.json", "pnpm-workspace.yaml"];

/**
 * Pattern extracting owner and name from an SSH or HTTPS git remote URL.
 * @hime5 msch.consumer-repositories.remote-pattern
 */
const REMOTE = /[:/](?<owner>[^/:]+)\/(?<name>[^/]+?)(?:\.git)?$/u;

/**
 * API path listing the repositories a GitHub App installation token reaches.
 * @hime5 msch.consumer-repositories.installation-path
 */
const INSTALLATION = "/installation/repositories";

/**
 * API path listing the repositories the user of a personal token owns.
 * @hime5 msch.consumer-repositories.owned-path
 */
const OWNED = "/user/repos?affiliation=owner";

/**
 * jq expression keeping the name, archived and fork flags of each repository as one JSON line.
 * @hime5 msch.consumer-repositories.repository-fields
 */
const REPOSITORY_FIELDS = "{full_name,archived,fork}|tojson";

/** Fields of a GitHub repository listing that decide whether it can consume packages. */
const Repository = Schema.Struct({
  full_name: Schema.String,
  archived: Schema.Boolean,
  fork: Schema.Boolean,
});

/** Parses one JSON listing line, yielding nothing for lines that are not repositories. */
const decodeRepository = Schema.decodeUnknownOption(Schema.fromJsonString(Repository));

/**
 * Repository that may depend on the packages a workspace publishes.
 * @internal
 */
export interface Consumer {
  readonly fullName: string;
}

/**
 * Reads repositories from gh listing output, dropping archived ones and forks.
 * @internal
 */
export const repositoriesOf = (lines: string): readonly Consumer[] =>
  pipe(
    Str.split("\n")(lines),
    Arr.flatMap((line) => Option.toArray(decodeRepository(line))),
    Arr.filter(({ archived, fork }) => !archived && !fork),
    Arr.map(({ full_name: fullName }) => ({ fullName })),
  );

/**
 * Gets the owner/name of a repository from its git remote URL.
 * @internal
 */
export const remoteOf = (url: string): Option.Option<string> =>
  pipe(
    Option.fromNullishOr(REMOTE.exec(url)),
    Option.flatMapNullishOr(({ groups }) => groups),
    Option.map(({ owner, name }) => `${owner ?? ""}/${name ?? ""}`),
  );

/**
 * Keeps the repositories of the same owner as the publishing repository, excluding that repository
 * itself.
 * @internal
 */
export const consumersOf =
  (repositories: readonly Consumer[]) =>
  (self: string): readonly Consumer[] => {
    const prefix = pipe(
      Str.split("/")(self),
      Arr.head,
      Option.getOrElse(() => ""),
    );
    return pipe(
      repositories,
      Arr.filter(({ fullName }) => Str.startsWith(`${prefix}/`)(fullName) && fullName !== self),
    );
  };

/**
 * Same-owner repositories other than the publisher, or nothing when the token reaches none of them.
 * @internal
 */
export const visibleConsumers =
  (repositories: readonly Consumer[]) =>
  (self: string): Option.Option<readonly Consumer[]> =>
    Option.liftPredicate(consumersOf(repositories)(self), Arr.isReadonlyArrayNonEmpty);

/**
 * Tells whether a manifest text names any of the given packages.
 * @internal
 */
export const mentionsAny =
  (names: readonly string[]) =>
  (text: string): boolean =>
    pipe(
      names,
      Arr.some((name) => Str.includes(name)(text)),
    );

/** Environment passing a token to gh when one is given. */
const envOf = (token: Option.Option<string>): Readonly<Record<string, string>> =>
  Option.match(token, { onNone: () => ({}), onSome: (value) => ({ GH_TOKEN: value }) });

/** Calls gh api and yields its output only when the call succeeded. */
const apiOutput = (
  args: readonly string[],
  token: Option.Option<string>,
): Spawned<Option.Option<string>> =>
  finished({ command: GH, args: ["api", ...args], env: envOf(token) }).pipe(
    Effect.map(({ output, code }) =>
      pipe(
        Option.some(output),
        Option.filter(() => code === SUCCESS),
      ),
    ),
  );

/** Lists repositories from a paginated API path through a jq expression. */
const listing = (
  path: string,
  expression: string,
  token: Option.Option<string>,
): Spawned<Option.Option<readonly Consumer[]>> =>
  apiOutput(["--paginate", path, "--jq", expression], token).pipe(
    Effect.map(Option.map(repositoriesOf)),
  );

/**
 * Lists the repositories an installation token reaches, falling back to those the user owns.
 * @internal
 */
export const listRepositories = (
  token: Option.Option<string>,
): Spawned<Option.Option<readonly Consumer[]>> =>
  listing(INSTALLATION, `.repositories[]|${REPOSITORY_FIELDS}`, token).pipe(
    Effect.flatMap(
      Option.match({
        onNone: () => listing(OWNED, `.[]|${REPOSITORY_FIELDS}`, token),
        onSome: (found) => Effect.succeedSome(found),
      }),
    ),
  );

/**
 * Fetches the package.json and pnpm-workspace.yaml of a repository as one text, empty where a file
 * is missing.
 * @internal
 */
export const manifestsOf =
  (token: Option.Option<string>) =>
  ({ fullName }: Consumer): Spawned<string> =>
    Effect.forEach(
      MANIFESTS,
      (file) =>
        apiOutput([`repos/${fullName}/contents/${file}`, "-H", READ_RAW], token).pipe(
          Effect.map(Option.getOrElse(() => "")),
        ),
      { concurrency: 1 },
    ).pipe(Effect.map(Arr.join("\n")));
