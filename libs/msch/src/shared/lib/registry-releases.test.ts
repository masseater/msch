import { layer } from "@effect/vitest";
import { Effect, Exit, Layer } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import type { HttpClientRequest } from "effect/http";
import { expect } from "vite-plus/test";

import { registryRelease } from "./registry-releases.ts";
import type { LookupError, Release } from "./registry-releases.ts";

const NOT_FOUND = 404;
const UNAVAILABLE = 503;
const PUBLISHED_BODY = {
  "dist-tags": { latest: "1.2.0" },
  versions: { "1.0.0": {}, "1.2.0": { dependencies: { effect: "^4" } } },
};

const releaseFrom = (response: () => Response): Effect.Effect<Release, LookupError> =>
  registryRelease("npm", "@example/pkg").pipe(
    Effect.provideService(
      HttpClient.HttpClient,
      HttpClient.make((request: HttpClientRequest.HttpClientRequest) =>
        Effect.succeed(HttpClientResponse.fromWeb(request, response())),
      ),
    ),
  );

layer(Layer.empty)("registry release of an npm package", (it) => {
  it.effect("is empty while the package is not on the registry", () =>
    Effect.gen(function* notPublished() {
      const release = yield* releaseFrom(() => new Response("", { status: NOT_FOUND }));

      expect(release).toStrictEqual({ versions: [], latestDependencies: {} });
    }),
  );

  it.effect("lists the published versions and what the latest declares", () =>
    Effect.gen(function* published() {
      const release = yield* releaseFrom(() => Response.json(PUBLISHED_BODY));

      expect(release).toStrictEqual({
        versions: ["1.0.0", "1.2.0"],
        latestDependencies: { effect: "^4" },
      });
    }),
  );

  it.effect("still fails when the registry is unavailable", () =>
    Effect.gen(function* unavailable() {
      const outcome = yield* Effect.exit(
        releaseFrom(() => new Response("", { status: UNAVAILABLE })),
      );

      expect(Exit.isFailure(outcome)).toBe(true);
    }),
  );
});
