import { layer } from "@effect/vitest";
import { Effect, Exit, Layer } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import type { HttpClientRequest } from "effect/http";
import { expect } from "vite-plus/test";

import { registryRelease } from "./registry-releases.ts";
import type { LookupError, Release } from "./registry-releases.ts";

/**
 * HTTP status the registry answers for a package that was never published.
 * @hime5 msch.test.registry-releases.not-found
 */
const NOT_FOUND = 404;

/**
 * HTTP status of a registry outage, which must still fail the lookup.
 * @hime5 msch.test.registry-releases.unavailable
 */
const UNAVAILABLE = 503;

/**
 * Registry document of a package with two versions whose latest declares a dependency.
 * @hime5 msch.test.registry-releases.published-body
 */
const PUBLISHED_BODY = {
  "dist-tags": { latest: "1.2.0" },
  versions: { "1.0.0": {}, "1.2.0": { dependencies: { effect: "^4" } } },
};

/** Looks up an npm package against a fake HTTP client that answers with the given response. */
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

layer(Layer.empty)("prereleases of an npm package", (it) => {
  it.effect("leaves out prereleases that no dist-tag points at, such as test builds", () =>
    Effect.gen(function* prereleases() {
      const release = yield* releaseFrom(() =>
        Response.json({
          "dist-tags": { latest: "2.0.0-beta.88", next: "2.0.0-beta.72" },
          versions: {
            "1.9.0": {},
            "2.0.0-beta.72": {},
            "2.0.0-beta.87": {},
            "2.0.0-beta.88": {},
            "2.0.0-beta.test-export-fix-3": {},
            "2.0.0-cli-shim.1": {},
            "2.0.0-fix-redacted": {},
          },
        }),
      );

      expect(release.versions).toStrictEqual(["1.9.0", "2.0.0-beta.72", "2.0.0-beta.88"]);
    }),
  );
});
