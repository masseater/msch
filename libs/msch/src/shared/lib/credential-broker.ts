import { mask } from "@r_masseater/masseater-utils/github-workflow";
import { Config, Effect, Option, Redacted, Schema } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";

import { ownerSettings } from "./owner-settings.ts";
import type { CredentialBroker } from "./owner-settings.ts";

const REPOSITORY_ROOT = ".";

const IdToken = Schema.Struct({ value: Schema.String });

/** @internal */
export const oidcToken = Effect.fn("broker.oidc")(function* oidcToken(
  requestUrl: string,
  requestToken: Redacted.Redacted,
  audience: string,
) {
  const client = yield* HttpClient.HttpClient;
  const request = HttpClientRequest.get(
    `${requestUrl}&audience=${encodeURIComponent(audience)}`,
  ).pipe(HttpClientRequest.bearerToken(Redacted.value(requestToken)));
  const response = yield* HttpClient.filterStatusOk(client).execute(request);
  const { value } = yield* HttpClientResponse.schemaBodyJson(IdToken)(response);
  yield* mask(value);
  return value;
});

/** @internal */
export const actionsOidcToken = Effect.fn("broker.actionsOidc")(function* actionsOidcToken({
  audience,
}: CredentialBroker) {
  const requestUrl = yield* Config.option(Config.String("ACTIONS_ID_TOKEN_REQUEST_URL"));
  const requestToken = yield* Config.option(Config.Redacted("ACTIONS_ID_TOKEN_REQUEST_TOKEN"));
  if (Option.isNone(requestUrl) || Option.isNone(requestToken)) {
    return Option.none<string>();
  }
  const token = yield* oidcToken(requestUrl.value, requestToken.value, audience);
  return Option.some(token);
});

/** @internal */
export const repositoryBroker = Effect.map(ownerSettings(REPOSITORY_ROOT), ({ broker }) => broker);
