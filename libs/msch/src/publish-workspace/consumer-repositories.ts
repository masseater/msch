import { finished } from "@r_masseater/node-repo/github-workflow";
import type { CommandFailed } from "@r_masseater/node-repo/github-workflow";
import { Array as Arr, Effect, Option, Schema, String as Str, pipe } from "effect";
import type { PlatformError } from "effect";
import type { ChildProcessSpawner } from "effect/process";

/** @internal */
export type Spawned<Success> = Effect.Effect<
  Success,
  CommandFailed | PlatformError.PlatformError,
  ChildProcessSpawner.ChildProcessSpawner
>;

/** @hime5 msch.consumer-repositories.gh-command */
const GH = "gh";

/** @hime5 msch.consumer-repositories.success-code */
const SUCCESS = 0;

/** @hime5 msch.consumer-repositories.raw-accept-header */
const READ_RAW = "Accept: application/vnd.github.raw+json";

/** @hime5 msch.consumer-repositories.manifests */
const MANIFESTS = ["package.json", "pnpm-workspace.yaml"];

/** @hime5 msch.consumer-repositories.installation-path */
const INSTALLATION = "/installation/repositories";

/** @hime5 msch.consumer-repositories.owned-path */
const OWNED = "/user/repos?affiliation=owner";

/** @hime5 msch.consumer-repositories.repository-fields */
const REPOSITORY_FIELDS = "{full_name,archived,fork}|tojson";

/** @hime5 msch.consumer-repositories.repository */
const Repository = Schema.Struct({
  full_name: Schema.String,
  archived: Schema.Boolean,
  fork: Schema.Boolean,
});

const decodeRepository = Schema.decodeUnknownOption(Schema.fromJsonString(Repository));

/**
 * @hime5 msch.consumer-repositories.consumer
 * @internal
 */
export interface Consumer {
  readonly fullName: string;
}

/** @internal */
export const repositoriesOf = (lines: string): readonly Consumer[] =>
  pipe(
    Str.split("\n")(lines),
    Arr.flatMap((line) => Option.toArray(decodeRepository(line))),
    Arr.filter(({ archived, fork }) => !archived && !fork),
    Arr.map(({ full_name: fullName }) => ({ fullName })),
  );

/** @hime5 msch.consumer-repositories.start */
const START = 0;

const stripGitSuffix = (name: string): string => {
  if (Str.endsWith(".git")(name)) {
    return Str.slice(START, name.length - ".git".length)(name);
  }
  return name;
};

const pathPartOf = (url: string): string => {
  if (URL.canParse(url)) {
    return new URL(url).pathname;
  }
  return pipe(
    url,
    Str.lastIndexOf(":"),
    Option.match({
      onNone: () => url,
      onSome: (colonIndex) => Str.slice(colonIndex + ":".length)(url),
    }),
  );
};

/** @internal */
export const remoteOf = (url: string): Option.Option<string> => {
  const [rawName, owner] = pipe(
    pathPartOf(url),
    Str.split("/"),
    Arr.filter(Str.isNonEmpty),
    Arr.reverse,
  );
  return pipe(
    Option.all([Option.fromNullishOr(owner), Option.fromNullishOr(rawName)]),
    Option.flatMap(([repoOwner, repoRawName]) => {
      const name = stripGitSuffix(repoRawName);
      if (Str.isEmpty(name)) {
        return Option.none();
      }
      return Option.some(`${repoOwner}/${name}`);
    }),
  );
};

/** @internal */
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

/** @internal */
export const visibleConsumers =
  (repositories: readonly Consumer[]) =>
  (self: string): Option.Option<readonly Consumer[]> =>
    Option.liftPredicate(consumersOf(repositories)(self), Arr.isReadonlyArrayNonEmpty);

/** @internal */
export const mentionsAny =
  (names: readonly string[]) =>
  (text: string): boolean =>
    pipe(
      names,
      Arr.some((name) => Str.includes(name)(text)),
    );

const envOf = (token: Option.Option<string>): Readonly<Record<string, string>> =>
  Option.match(token, { onNone: () => ({}), onSome: (value) => ({ GH_TOKEN: value }) });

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

const listing = (
  path: string,
  expression: string,
  token: Option.Option<string>,
): Spawned<Option.Option<readonly Consumer[]>> =>
  apiOutput(["--paginate", path, "--jq", expression], token).pipe(
    Effect.map(Option.map(repositoriesOf)),
  );

/** @internal */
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

/** @internal */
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
