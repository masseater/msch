import { finished } from "@r_masseater/masseater-utils/github-workflow";
import type { CommandFailed } from "@r_masseater/masseater-utils/github-workflow";
import { Array as Arr, Effect, Option, Schema, String as Str, pipe } from "effect";
import type { PlatformError } from "effect";
import type { ChildProcessSpawner } from "effect/process";

/** @internal */
export type Spawned<Success> = Effect.Effect<
  Success,
  CommandFailed | PlatformError.PlatformError,
  ChildProcessSpawner.ChildProcessSpawner
>;

const GH = "gh";
const SUCCESS = 0;
const READ_RAW = "Accept: application/vnd.github.raw+json";
const MANIFESTS = ["package.json", "pnpm-workspace.yaml"];
const REMOTE = /[:/](?<owner>[^/:]+)\/(?<name>[^/]+?)(?:\.git)?$/u;
const INSTALLATION = "/installation/repositories";
const OWNED = "/user/repos?affiliation=owner";
const REPOSITORY_FIELDS = "{full_name,archived,fork}|tojson";

const Repository = Schema.Struct({
  full_name: Schema.String,
  archived: Schema.Boolean,
  fork: Schema.Boolean,
});

const decodeRepository = Schema.decodeUnknownOption(Schema.fromJsonString(Repository));

/** @internal */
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

/** @internal */
export const remoteOf = (url: string): Option.Option<string> =>
  pipe(
    Option.fromNullishOr(REMOTE.exec(url)),
    Option.flatMapNullishOr(({ groups }) => groups),
    Option.map(({ owner, name }) => `${owner ?? ""}/${name ?? ""}`),
  );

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
