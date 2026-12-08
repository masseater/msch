import { NO_PATH } from "@r_masseater/y8";
import type { GithubReference, NpmReference, Reference } from "@r_masseater/y8";
import { Array as Arr, Effect, HashSet, Match, Option, Schema, String as Str, pipe } from "effect";
import { HttpClientResponse } from "effect/http";
import type { HttpClient, HttpClientError } from "effect/http";

import { githubToken, jsonLookup, sent } from "#/shared/lib/lookup.ts";
import type { Lookup } from "#/shared/lib/lookup.ts";
import { abbreviatedLookup } from "#/shared/lib/package-routes.ts";

import { declaredSymbols, grammarOf, supportedExtensions } from "./declared-symbols.ts";

/** @hime5 msch.resolve-reference.github-api Base of the GitHub REST API addresses for repositories and their contents. */
const GITHUB = "https://api.github.com/repos/";

/** @hime5 msch.resolve-reference.raw-media-type Accept header that makes GitHub answer with a file's raw text, so its declared symbols can be read. */
const RAW = "application/vnd.github.raw+json";

/** @hime5 msch.resolve-reference.not-found HTTP status meaning the pointed-at repository, file or package does not exist. */
const NOT_FOUND = 404;

/** @hime5 msch.resolve-reference.multiple-choices Lowest HTTP status that is not a success, from which a lookup counts as unanswered. */
const MULTIPLE_CHOICES = 300;

/** @hime5 msch.resolve-reference.separator Character between segments of a file path, split so each segment is URL-encoded alone. */
const SEPARATOR = "/";

/** @hime5 msch.resolve-reference.latest Dist-tag npm resolves when a reference names no version. */
const LATEST = "latest";

/** @internal */
export type Outcome =
  | { readonly kind: "found" }
  | { readonly kind: "broken"; readonly reason: string }
  | { readonly kind: "unchecked"; readonly reason: string };

/** @hime5 msch.resolve-reference.found Verdict for a reference whose target exists and is current. */
const found: Outcome = { kind: "found" };

const broken = (reason: string): Outcome => ({ kind: "broken", reason });

const unchecked = (reason: string): Outcome => ({ kind: "unchecked", reason });

const Repository = Schema.Struct({
  full_name: Schema.String,
  archived: Schema.Boolean,
  default_branch: Schema.String,
});

const Version = Schema.Struct({ deprecated: Schema.optional(Schema.String) });

const Packument = Schema.Struct({
  "dist-tags": Schema.Record(Schema.String, Schema.String),
  versions: Schema.Record(Schema.String, Version),
});

type Failure = HttpClientError.HttpClientError | Schema.SchemaError;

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

const symbolOutcome = Effect.fn("symbolOutcome")(function* symbolOutcome(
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
  if (checked.kind !== "found" || reference.path === NO_PATH) {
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

const githubOutcome = Effect.fn("githubOutcome")(function* githubOutcome(
  reference: GithubReference,
) {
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
