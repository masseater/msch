import { layer } from "@effect/vitest";
import { decodeVersionedPackageJson } from "@r_masseater/pnpm-files/npm";
import { nodeServicesLayer } from "@r_masseater/repo-kit/node-repository-files";
import { ConfigProvider, Effect, String as Str } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import { expect } from "vite-plus/test";

import { requireNames } from "./missing-names.ts";

/** @hime5 msch.test.missing-names.not-found */
const NOT_FOUND = 404;

const answerTo = (url: string): Response => {
  if (Str.includes("known")(url)) {
    return Response.json({ versions: {} });
  }
  return new Response("", { status: NOT_FOUND });
};

const required = Effect.fn(
  function* required(name: string) {
    const manifest = yield* Effect.fromOption(
      decodeVersionedPackageJson(`{ "name": "${name}", "version": "0.1.0" }`),
    );
    return yield* requireNames(manifest);
  },
  Effect.provideService(
    HttpClient.HttpClient,
    HttpClient.make((request) =>
      Effect.succeed(HttpClientResponse.fromWeb(request, answerTo(request.url))),
    ),
  ),
  Effect.provideService(
    ConfigProvider.ConfigProvider,
    ConfigProvider.fromEnvRecord({ GITHUB_REPOSITORY: "acme/tools" }),
  ),
);

layer(nodeServicesLayer)("the names a publish needs on npm", (it) => {
  it.effect("pass when npm has them", () =>
    Effect.gen(function* passes() {
      const names = yield* required("@acme/known");

      expect(names).toStrictEqual(["@acme/known"]);
    }),
  );

  it.effect("stop the publish with the steps that make a missing one", () =>
    Effect.gen(function* stops() {
      const failure = yield* Effect.flip(required("@acme/new"));

      expect(failure.message).toContain("npm has no package named @acme/new");
      expect(failure.message).toContain("the workflow publish.yml and the environment npm.");
      expect(failure.message).toContain("the repository acme/tools");
    }),
  );
});
