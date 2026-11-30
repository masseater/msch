import { it } from "@effect/vitest";
import { ConfigProvider, Effect, Option, String as Str } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import { expect } from "vite-plus/test";

import type { CredentialBroker } from "#/shared/lib/owner-settings.ts";

import { credentialFrom } from "./broker.ts";

const OIDC_URL = "https://oidc.example.test/token?api-version=2.0";
const NPM = { kind: "npm", field: "npmToken" };
const OIDC_BODY = { value: "oidc-token" };
const BROKER_BODY = { npmToken: "t" };

const bodyFor = (url: string): object => {
  if (Str.startsWith(OIDC_URL)(url)) {
    return OIDC_BODY;
  }
  return BROKER_BODY;
};

const inActions = ConfigProvider.fromUnknown({
  ACTIONS_ID_TOKEN_REQUEST_URL: OIDC_URL,
  ACTIONS_ID_TOKEN_REQUEST_TOKEN: "request-token",
});

const issuedWith = Effect.fn("issuedWith")(function* issuedWith(
  broker: Option.Option<CredentialBroker>,
) {
  const requests: string[] = [];
  const client = HttpClient.make((request) => {
    requests.push(`${request.method} ${request.url}`);
    const response = Response.json(bodyFor(request.url));
    return Effect.succeed(HttpClientResponse.fromWeb(request, response));
  });
  const token = yield* credentialFrom(broker, NPM).pipe(
    Effect.provideService(HttpClient.HttpClient, client),
    Effect.provideService(ConfigProvider.ConfigProvider, inActions),
  );
  return { token, requests };
});

it.effect("asks the configured broker with its own audience", () =>
  Effect.gen(function* asksTheConfiguredBroker() {
    const found = yield* issuedWith(
      Option.some({ url: "https://broker.example.test/", audience: "example-broker" }),
    );
    expect(found).toStrictEqual({
      token: Option.some("t"),
      requests: [
        `GET ${OIDC_URL}&audience=example-broker`,
        "POST https://broker.example.test/?only=npm",
      ],
    });
  }),
);

it.effect("sends no token anywhere when msch.broker is false", () =>
  Effect.gen(function* sendsNothing() {
    const found = yield* issuedWith(Option.none());
    expect(found).toStrictEqual({ token: Option.none(), requests: [] });
  }),
);
