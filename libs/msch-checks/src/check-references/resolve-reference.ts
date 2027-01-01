import {
  fetched,
  githubToken,
  jsonLookup,
  publicLookup,
  sent,
} from "@r_masseater/msch-workspace/lookup";
import { abbreviatedLookup } from "@r_masseater/msch-workspace/package-routes";
import type { describeReference } from "@r_masseater/y8-rules";
import {
  Array as Arr,
  Effect,
  HashSet,
  Match,
  Option,
  Schema,
  String as Str,
  identity,
  pipe,
} from "effect";
import { HttpClientResponse } from "effect/http";
import type { HttpClient, HttpClientError } from "effect/http";

import { declaredSymbols, grammarOf, supportedExtensions } from "./declared-symbols.ts";

type Lookup = ReturnType<typeof jsonLookup>;

type GithubReference = Extract<
  Parameters<typeof describeReference>[0],
  { readonly kind: "github" }
>;

type NpmReference = Extract<Parameters<typeof describeReference>[0], { readonly kind: "npm" }>;

type Reference = Parameters<typeof describeReference>[0];

/** @hime5 msch.resolve-reference.github-api */
const GITHUB = "https://api.github.com/repos/";

/** @hime5 msch.resolve-reference.github-files */
const FILES = "https://raw.githubusercontent.com/";

/** @hime5 msch.resolve-reference.github-web */
const WEB = "https://github.com/";

/** @hime5 msch.resolve-reference.refs-listing */
const REFS = ".git/info/refs?service=git-upload-pack";

/** @hime5 msch.resolve-reference.default-branch */
const DEFAULT_BRANCH = "HEAD";

/** @hime5 msch.resolve-reference.raw-media-type */
const RAW = "application/vnd.github.raw+json";

/** @hime5 msch.resolve-reference.not-found */
const NOT_FOUND = 404;

/** @hime5 msch.resolve-reference.multiple-choices */
const MULTIPLE_CHOICES = 300;

/** @hime5 msch.resolve-reference.separator */
const SEPARATOR = "/";

/** @hime5 msch.resolve-reference.latest */
const LATEST = "latest";

/**
 * @hime5 msch.resolve-reference.outcome
 * @internal
 */
export type Outcome =
  | { readonly kind: "found" }
  | { readonly kind: "broken"; readonly reason: string }
  | { readonly kind: "unchecked"; readonly reason: string };

/** @hime5 msch.resolve-reference.found */
const found: Outcome = { kind: "found" };

const broken = (reason: string): Outcome => ({ kind: "broken", reason });

const unchecked = (reason: string): Outcome => ({ kind: "unchecked", reason });

/** @hime5 msch.resolve-reference.repository */
const Repository = Schema.Struct({
  full_name: Schema.String,
  archived: Schema.Boolean,
  default_branch: Schema.String,
});

/** @hime5 msch.resolve-reference.version */
const Version = Schema.Struct({ deprecated: Schema.optional(Schema.String) });

/** @hime5 msch.resolve-reference.packument */
const Packument = Schema.Struct({
  "dist-tags": Schema.Record(Schema.String, Schema.String),
  versions: Schema.Record(Schema.String, Version),
});

/** @hime5 msch.resolve-reference.failure */
type Failure = HttpClientError.HttpClientError | Schema.SchemaError;

/** @hime5 msch.resolve-reference.lookups */
type Lookups = Effect.Effect<Outcome, Failure, HttpClient.HttpClient>;

const answered = (
  lookup: Lookup,
  missing: string,
  next: (response: HttpClientResponse.HttpClientResponse) => Lookups,
): Lookups =>
  Effect.flatMap(sent(lookup), (response) => {
    if (response.status === NOT_FOUND) {
      return Effect.succeed(broken(missing));
    }
    if (response.status >= MULTIPLE_CHOICES) {
      return Effect.succeed(unchecked(`the lookup answered HTTP ${String(response.status)}`));
    }
    return next(response);
  });

const encodedPath = (path: string): string =>
  pipe(Str.split(path, SEPARATOR), Arr.map(encodeURIComponent), Arr.join(SEPARATOR));

const repositoryOutcome = (
  { owner, repo }: GithubReference,
  repository: typeof Repository.Type,
): Outcome => {
  if (Str.toLowerCase(repository.full_name) !== Str.toLowerCase(`${owner}/${repo}`)) {
    return broken(`${owner}/${repo} has moved to ${repository.full_name}. Point at the new name.`);
  }
  if (repository.archived) {
    return broken(
      `${owner}/${repo} is archived. Point at the repository that replaced it, or drop the pointer.`,
    );
  }
  return found;
};

const symbolOutcome = Effect.fn(function* symbolOutcome(
  { path }: GithubReference,
  symbol: string,
  source: string,
) {
  const grammar = grammarOf(path);
  if (Option.isNone(grammar)) {
    return broken(
      `${path} is not a file msch can read symbols from. Drop #${symbol}, or point at a file with one of the extensions ${Arr.join(supportedExtensions, ", ")}.`,
    );
  }
  const declared = yield* Effect.option(declaredSymbols(grammar.value, source));
  return Option.match(declared, {
    onNone: () => unchecked(`the ${grammar.value} grammar could not read ${path}`),
    onSome: (names) => {
      if (HashSet.has(names, symbol)) {
        return found;
      }
      return broken(`${path} declares no ${symbol}. Fix the name or point at where it lives now.`);
    },
  });
});

const repositoryContentsOutcome = (
  reference: GithubReference,
  repository: typeof Repository.Type,
  token: Option.Option<string>,
): Lookups => {
  const checked = repositoryOutcome(reference, repository);
  if (checked.kind !== "found" || Str.isEmpty(reference.path)) {
    return Effect.succeed(checked);
  }
  const branch = Option.getOrElse(reference.ref, () => repository.default_branch);
  const url = `${GITHUB}${reference.owner}/${reference.repo}/contents/${encodedPath(reference.path)}?ref=${encodeURIComponent(branch)}`;
  const missing = `${reference.path} does not exist on ${branch} of ${reference.owner}/${reference.repo}. Point at where it lives now.`;
  return Option.match(reference.symbol, {
    onNone: () => answered(jsonLookup({ url, token }), missing, () => Effect.succeed(found)),
    onSome: (symbol) =>
      answered({ url, token, accept: RAW }, missing, (response) =>
        response.text.pipe(Effect.flatMap((source) => symbolOutcome(reference, symbol, source))),
      ),
  });
};

const withoutApi = ({ owner, repo, path, ref }: GithubReference): Lookup => {
  if (Str.isEmpty(path)) {
    return publicLookup(`${WEB}${owner}/${repo}${REFS}`);
  }
  const branch = Option.getOrElse(ref, () => DEFAULT_BRANCH);
  return publicLookup(`${FILES}${owner}/${repo}/${encodedPath(branch)}/${encodedPath(path)}`);
};

const publicOutcome = (reference: GithubReference): Lookups =>
  Effect.flatMap(fetched(withoutApi(reference)), (response) =>
    Option.match(reference.symbol, {
      onNone: () => Effect.succeed(found),
      onSome: (symbol) =>
        response.text.pipe(Effect.flatMap((source) => symbolOutcome(reference, symbol, source))),
    }),
  );

const apiOutcome = Effect.fn(function* apiOutcome(reference: GithubReference) {
  const token = yield* githubToken;
  const lookup = jsonLookup({ url: `${GITHUB}${reference.owner}/${reference.repo}`, token });
  const missing = `${reference.owner}/${reference.repo} does not exist, or the token in GH_TOKEN cannot read it.`;
  return yield* answered(lookup, missing, (response) =>
    response.pipe(
      HttpClientResponse.schemaBodyJson(Repository),
      Effect.flatMap((repository) => repositoryContentsOutcome(reference, repository, token)),
    ),
  );
});

const withFailure = (outcome: Outcome, message: string): Outcome => {
  if (outcome.kind === "found") {
    return outcome;
  }
  return { ...outcome, reason: `${outcome.reason} Without the API: ${message}` };
};

const githubOutcome = (reference: GithubReference): Lookups =>
  apiOutcome(reference).pipe(
    Effect.filterOrElse(
      ({ kind }) => kind !== "unchecked",
      (outcome) =>
        publicOutcome(reference).pipe(
          Effect.match({
            onFailure: ({ message }) => withFailure(outcome, message),
            onSuccess: identity,
          }),
        ),
    ),
  );

const versionOf = (
  { "dist-tags": tags }: typeof Packument.Type,
  requested: Option.Option<string>,
): Option.Option<string> =>
  Option.match(requested, {
    onNone: () => Option.fromNullishOr(tags[LATEST]),
    onSome: (asked) =>
      Option.fromNullishOr(tags[asked]).pipe(
        Option.getOrElse(() => asked),
        Option.some,
      ),
  });

const versionOutcome = (
  { name, version }: NpmReference,
  packument: typeof Packument.Type,
): Outcome =>
  Option.match(versionOf(packument, version), {
    onNone: () => broken(`${name} has no ${LATEST} tag.`),
    onSome: (resolved) =>
      Option.match(Option.fromNullishOr(packument.versions[resolved]), {
        onNone: () => broken(`${name}@${resolved} is not published on npm.`),
        onSome: ({ deprecated }) =>
          Option.match(Option.fromNullishOr(deprecated), {
            onNone: () => found,
            onSome: (message) => broken(`${name}@${resolved} is deprecated: ${message}`),
          }),
      }),
  });

const npmOutcome = (reference: NpmReference): Lookups =>
  answered(
    abbreviatedLookup(reference.name),
    `${reference.name} is not published on npm.`,
    (response) =>
      response.pipe(
        HttpClientResponse.schemaBodyJson(Packument),
        Effect.map((packument) => versionOutcome(reference, packument)),
      ),
  );

/** @internal */
export const resolveReference = (
  reference: Reference,
): Effect.Effect<Outcome, never, HttpClient.HttpClient> =>
  Match.value(reference).pipe(
    Match.discriminatorsExhaustive("kind")({ github: githubOutcome, npm: npmOutcome }),
    Effect.match({
      onFailure: (failure) => unchecked(`the lookup failed: ${String(failure)}`),
      onSuccess: (outcome) => outcome,
    }),
  );
