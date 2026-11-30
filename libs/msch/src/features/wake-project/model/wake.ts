import { Boolean as Bool, Console, Effect, Option, Schema } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";

import { actionsOidcToken, repositoryBroker } from "#/shared/lib/credential-broker.ts";
import type { CredentialBroker } from "#/shared/lib/owner-settings.ts";

const Woken = Schema.Struct({ woken: Schema.Boolean });

const askBroker = Effect.fn("wake.askBroker")(function* askBroker(
  broker: CredentialBroker,
  oidc: string,
) {
  const client = yield* HttpClient.HttpClient;
  const request = HttpClientRequest.post(`${broker.url}wake/main-red`).pipe(
    HttpClientRequest.bearerToken(oidc),
  );
  const response = yield* HttpClient.filterStatusOk(client).execute(request);
  const { woken } = yield* HttpClientResponse.schemaBodyJson(Woken)(response);
  return yield* Console.log(
    Bool.match(woken, {
      onTrue: () => "Asked the project to fix main",
      onFalse: () => "Asked recently: skipped",
    }),
  );
});

/** @internal */
export const wakeOnRedMain = Effect.fn("wake.redMain")(function* wakeOnRedMain() {
  const broker = yield* repositoryBroker;
  if (Option.isNone(broker)) {
    return yield* Console.log("msch.broker is false: no credential broker to tell");
  }
  const oidc = yield* actionsOidcToken(broker.value);
  if (Option.isNone(oidc)) {
    return yield* Console.log("Not running in GitHub Actions: nothing to tell the broker");
  }
  return yield* askBroker(broker.value, oidc.value);
});
