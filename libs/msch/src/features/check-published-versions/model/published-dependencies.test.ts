import { layer } from "@effect/vitest";
import { changedRepositoryWith, fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Clock, ConfigProvider, Effect, Option, Record as Rec, pipe } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import type { HttpClientRequest } from "effect/http";
import { TestClock } from "effect/testing";
import { expect } from "vite-plus/test";

import { missingVersions } from "./published-dependencies.ts";
import type { Reach } from "./published-dependencies.ts";

/** Writes dependencies as the members of a JSON object. */
const dependencyLines = (dependencies: Readonly<Record<string, string>>): string =>
  pipe(
    Rec.toEntries(dependencies),
    Arr.map(([name, range]) => `"${name}":"${range}"`),
    Arr.join(","),
  );

/** Writes a package.json with a name, a version and dependencies. */
const manifest = (
  name: string,
  version: string,
  dependencies: Readonly<Record<string, string>>,
): string =>
  `{"name":"${name}","version":"${version}","dependencies":{${dependencyLines(dependencies)}}}\n`;

/**
 * Configuration that makes HEAD the base the change is compared with.
 * @hime5 msch.published-dependencies.test.with-base
 */
const withBase = ConfigProvider.fromUnknown({ VPA_BASE: "HEAD" });

/**
 * Versions that the fake registry has published for each package path.
 * @hime5 msch.published-dependencies.test.routes
 */
const routes: Readonly<Record<string, readonly string[]>> = {
  "registry.npmjs.org/@example-org%2fok": ["1.0.0", "1.2.0"],
  "registry.npmjs.org/@example-org%2fzed": ["1.0.0"],
  "registry.npmjs.org/@example-org%2fmerged": ["0.1.0"],
  "registry.npmjs.org/@example-org%2fsibling": ["1.0.0"],
};

/** Writes versions in the shape of the versions field of a registry document. */
const versionsOf = (found: readonly string[]): Readonly<Record<string, unknown>> =>
  Rec.fromEntries(
    pipe(
      found,
      Arr.map((version) => [version, {}] as const),
    ),
  );

/** Answers a registry request from the fake routes, or with not found. */
const respond = (
  request: HttpClientRequest.HttpClientRequest,
): Effect.Effect<HttpClientResponse.HttpClientResponse> => {
  const { hostname, pathname } = new URL(request.url);
  const versions = Rec.get(routes, `${hostname}${pathname}`);
  return Effect.succeed(
    HttpClientResponse.fromWeb(
      request,
      Option.match(versions, {
        onNone: () => new Response("", { status: 404 }),
        onSome: (found) => Response.json({ versions: versionsOf(found) }),
      }),
    ),
  );
};

/**
 * Time a published workspace has to reach npm after it lands on main.
 * @hime5 msch.published-dependencies.test.publish-window
 */
const PUBLISH_WINDOW_MS = 7_200_000;

/**
 * One minute, the time that passes while a publish is still in flight.
 * @hime5 msch.published-dependencies.test.minute
 */
const MINUTE_MS = 60_000;

/**
 * Repository where some dependency ranges are published, some are in flight and one is never
 * published.
 * @hime5 msch.published-dependencies.test.repository
 */
const repository = changedRepositoryWith(
  {
    "pnpm-workspace.yaml":
      'packages:\n  - "libs/*"\ncatalog:\n  "@example-org/zed": 9.0.0\n  "@example-org/sibling": ^2.0.0\n',
    "libs/merged/package.json": manifest("@example-org/merged", "0.2.0", {}),
    "libs/sibling/package.json": manifest("@example-org/sibling", "2.0.0", {}),
    "libs/bumped/package.json": manifest("@example-org/bumped", "1.0.0", {}),
    "libs/user/package.json": manifest("@example-org/user", "1.0.0", {
      "@example-org/merged": "workspace:*",
      "@example-org/bumped": "workspace:*",
      "@example-org/sibling": "catalog:",
      "@example-org/zed": "catalog:",
      "@example-org/ok": "^1.0.0",
      effect: "^4.0.0",
    }),
  },
  { "libs/bumped/package.json": manifest("@example-org/bumped", "1.1.0", {}) },
);

/** Runs the check at the given reach after the given time has passed since the commit. */
const missingIn = Effect.fn("missingIn")(function* missingIn(reach: Reach, elapsed: number) {
  const root = yield* repository;
  const committed = yield* TestClock.withLive(Clock.currentTimeMillis);
  yield* TestClock.setTime(committed + elapsed);
  const found = yield* missingVersions(root, reach).pipe(
    Effect.provideService(ConfigProvider.ConfigProvider, withBase),
    Effect.provideService(HttpClient.HttpClient, HttpClient.make(respond)),
  );
  return pipe(
    found,
    Arr.map(({ file, dependency }) => `${file} ${dependency}`),
  );
});

/**
 * Time just past the publish window, when a missing version counts as overdue.
 * @hime5 msch.published-dependencies.test.overdue
 */
const OVERDUE_MS = PUBLISH_WINDOW_MS + MINUTE_MS;

/**
 * Case where a change is told about ranges it can fix, whether or not the window has passed.
 * @hime5 msch.published-dependencies.test.reports-change
 */
const reportsWhatTheChangeCanFix = Effect.gen(function* reportsWhatTheChangeCanFix() {
  const inFlight = yield* missingIn("change", MINUTE_MS);
  const overdue = yield* missingIn("change", OVERDUE_MS);

  expect([inFlight, overdue]).toStrictEqual([
    ["libs/user/package.json @example-org/zed@9.0.0"],
    ["libs/user/package.json @example-org/zed@9.0.0"],
  ]);
});

/**
 * Case where landed versions are reported only once the publish window has passed.
 * @hime5 msch.published-dependencies.test.reports-landed
 */
const reportsLandedVersionsPublishNeverShipped = Effect.gen(function* reportsOverdue() {
  const inFlight = yield* missingIn("landed", MINUTE_MS);
  const overdue = yield* missingIn("landed", OVERDUE_MS);

  expect([inFlight, overdue]).toStrictEqual([
    [],
    [
      "libs/user/package.json @example-org/merged@0.2.0",
      "libs/user/package.json @example-org/sibling@^2.0.0",
    ],
  ]);
});

layer(fixtureLayer)("published dependencies", (it) => {
  it.effect(
    "reports for a change only the ranges that nothing in the repository will publish",
    () => reportsWhatTheChangeCanFix,
  );

  it.effect(
    "reports landed sibling versions still off npm once the publish window has passed",
    () => reportsLandedVersionsPublishNeverShipped,
  );
});
