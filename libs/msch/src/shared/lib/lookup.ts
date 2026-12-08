import { Config, Effect, Option } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import type { HttpClientError } from "effect/http";

import { SELF_HOMEPAGE } from "#/shared/config/index.ts";

/**
 * Identifies msch to the registries and APIs it calls.
 * @hime5 msch.lookup.user-agent
 */
const USER_AGENT = `msch (${SELF_HOMEPAGE})`;

/**
 * Media type of a JSON answer.
 * @internal
 * @hime5 msch.lookup.json-accept
 */
export const JSON_ACCEPT = "application/json";

/**
 * An HTTP read msch makes: the URL, an optional token and the media type it wants.
 * @internal
 */
export interface Lookup {
  readonly url: string;
  readonly token: Option.Option<string>;
  readonly accept: string;
}

/** Builds the HTTP request of a lookup. */
const requestOf = ({ url, token, accept }: Lookup): HttpClientRequest.HttpClientRequest => {
  const request = HttpClientRequest.get(url).pipe(
    HttpClientRequest.setHeader("user-agent", USER_AGENT),
    HttpClientRequest.setHeader("accept", accept),
  );
  return Option.match(token, {
    onNone: () => request,
    onSome: (value) => HttpClientRequest.bearerToken(value)(request),
  });
};

/**
 * Sends a lookup and returns whatever answer comes back.
 * @internal
 */
export const sent = (
  lookup: Lookup,
): Effect.Effect<
  HttpClientResponse.HttpClientResponse,
  HttpClientError.HttpClientError,
  HttpClient.HttpClient
> => HttpClient.HttpClient.pipe(Effect.flatMap((client) => client.execute(requestOf(lookup))));

/**
 * Sends a lookup and fails unless the answer is successful.
 * @internal
 */
export const fetched = (
  lookup: Lookup,
): Effect.Effect<
  HttpClientResponse.HttpClientResponse,
  HttpClientError.HttpClientError,
  HttpClient.HttpClient
> => sent(lookup).pipe(Effect.flatMap(HttpClientResponse.filterStatusOk));

/**
 * Builds a lookup that asks for JSON.
 * @internal
 */
export const jsonLookup = ({
  url,
  token,
}: {
  readonly url: string;
  readonly token: Option.Option<string>;
}): Lookup => ({
  url,
  token,
  accept: JSON_ACCEPT,
});

/**
 * Builds a lookup for a public JSON URL that needs no token.
 * @internal
 */
export const publicLookup = (url: string): Lookup => jsonLookup({ url, token: Option.none() });

/**
 * GitHub token from the environment, used to raise rate limits when present.
 * @internal
 * @hime5 msch.lookup.github-token
 */
export const githubToken: Effect.Effect<Option.Option<string>> = Config.option(
  Config.String("GH_TOKEN").pipe(Config.orElse(() => Config.String("GITHUB_TOKEN"))),
).pipe(Effect.orElseSucceed(() => Option.none<string>()));
