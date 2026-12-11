import { layer } from "@effect/vitest";
import { Effect, Exit, Layer } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import type { HttpClientRequest } from "effect/http";
import { expect } from "vite-plus/test";

import { registryRelease } from "./registry-releases.ts";
import type { LookupError, Release } from "./registry-releases.ts";

/** @hime5 msch.test.registry-releases.not-found */
const NOT_FOUND = 404;

/** @hime5 msch.test.registry-releases.unavailable */
const UNAVAILABLE = 503;

/** @hime5 msch.test.registry-releases.published-body */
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

layer(Layer.empty)("prereleases of an npm package", (it) => {
  it.effect("leaves out untagged test builds and arbitrary non-standard dist-tags", () =>
    Effect.gen(function* prereleases() {
      const release = yield* releaseFrom(() =>
        Response.json({
          "dist-tags": {
            latest: "2.0.0-beta.88",
            next: "2.0.0-beta.72",
            "pipeline-v2-test": "2.0.0-pipeline-v2-test",
            canary: "2.0.0-canary.1",
          },
          versions: {
            "1.9.0": {},
            "2.0.0-beta.72": {},
            "2.0.0-beta.87": {},
            "2.0.0-beta.88": {},
            "2.0.0-beta.test-export-fix-3": {},
            "2.0.0-cli-shim.1": {},
            "2.0.0-fix-redacted": {},
            "2.0.0-pipeline-v2-test": {},
            "2.0.0-canary.1": {},
          },
        }),
      );

      expect(release.versions).toStrictEqual(["1.9.0", "2.0.0-beta.72", "2.0.0-beta.88"]);
    }),
  );
});
