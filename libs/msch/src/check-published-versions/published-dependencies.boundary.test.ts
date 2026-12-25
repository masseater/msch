import { layer } from "@effect/vitest";
import {
  changedRepositoryWith,
  gitRepositoryWith,
  fixtureLayer,
} from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Clock, ConfigProvider, Effect, Option, Record as Rec, pipe } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import type { HttpClientRequest } from "effect/http";
import { TestClock } from "effect/testing";
import { expect } from "vite-plus/test";

import { missingVersions } from "./published-dependencies.ts";
import type { Reach } from "./published-dependencies.ts";

const dependencyLines = (dependencies: Readonly<Record<string, string>>): string =>
  pipe(
    Rec.toEntries(dependencies),
    Arr.map(([name, range]) => `"${name}":"${range}"`),
    Arr.join(","),
  );

const manifest = (
  name: string,
  version: string,
  dependencies: Readonly<Record<string, string>>,
): string =>
  `{"name":"${name}","version":"${version}","dependencies":{${dependencyLines(dependencies)}}}\n`;

/** @hime5 msch.published-dependencies.test.with-base */
const withBase = ConfigProvider.fromUnknown({ VPA_BASE: "HEAD" });

/** @hime5 msch.published-dependencies.test.routes */
const routes: Readonly<Record<string, readonly string[]>> = {
  "registry.npmjs.org/@example-org%2fok": ["1.0.0", "1.2.0"],
  "registry.npmjs.org/@example-org%2fzed": ["1.0.0"],
  "registry.npmjs.org/@example-org%2fmerged": ["0.1.0"],
  "registry.npmjs.org/@example-org%2fsibling": ["1.0.0"],
};

const versionsOf = (found: readonly string[]): Readonly<Record<string, unknown>> =>
  Rec.fromEntries(
    pipe(
      found,
      Arr.map((version) => [version, {}] as const),
    ),
  );

const answerOf = (request: HttpClientRequest.HttpClientRequest): Response => {
  const { hostname, pathname } = new URL(request.url);
  return Option.match(Rec.get(routes, `${hostname}${pathname}`), {
    onNone: () => new Response("", { status: 404 }),
    onSome: (found) => Response.json({ versions: versionsOf(found) }),
  });
};

const registry = (
  answer: (request: HttpClientRequest.HttpClientRequest) => Response,
): HttpClient.HttpClient =>
  HttpClient.make((request) =>
    Effect.succeed(HttpClientResponse.fromWeb(request, answer(request))),
  );

/** @hime5 msch.published-dependencies.test.publish-window */
const PUBLISH_WINDOW_MS = 7_200_000;

/** @hime5 msch.published-dependencies.test.minute */
const MINUTE_MS = 60_000;

/** @hime5 msch.published-dependencies.test.repository */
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

const missingIn = Effect.fn(function* missingIn(reach: Reach, elapsed: number) {
  const root = yield* repository;
  const committed = yield* TestClock.withLive(Clock.currentTimeMillis);
  yield* TestClock.setTime(committed + elapsed);
  const found = yield* missingVersions(root, reach).pipe(
    Effect.provideService(ConfigProvider.ConfigProvider, withBase),
    Effect.provideService(HttpClient.HttpClient, registry(answerOf)),
  );
  return pipe(
    found,
    Arr.map(({ file, dependency }) => `${file} ${dependency}`),
  );
});

/** @hime5 msch.published-dependencies.test.overdue */
const OVERDUE_MS = PUBLISH_WINDOW_MS + MINUTE_MS;

/** @hime5 msch.published-dependencies.test.reports-change */
const reportsWhatTheChangeCanFix = Effect.gen(function* reportsWhatTheChangeCanFix() {
  const inFlight = yield* missingIn("change", MINUTE_MS);
  const overdue = yield* missingIn("change", OVERDUE_MS);

  expect([inFlight, overdue]).toStrictEqual([
    ["libs/user/package.json @example-org/zed@9.0.0"],
    ["libs/user/package.json @example-org/zed@9.0.0"],
  ]);
});

/** @hime5 msch.published-dependencies.test.reports-landed */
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

/** @hime5 msch.published-dependencies.test.unshipped */
const UNSHIPPED = manifest("@example-org/user", "1.0.0", { "@example-org/zed": "^9.0.0" });

const answeringAfter = (
  statuses: readonly number[],
): ((request: HttpClientRequest.HttpClientRequest) => Response) => {
  const refusals = statuses.values();
  return (request) => {
    const { done, value } = refusals.next();
    if (done === true) {
      return answerOf(request);
    }
    return new Response("", { status: value });
  };
};

const reasonsAfter = Effect.fn(function* reasonsAfter(statuses: readonly number[]) {
  const root = yield* gitRepositoryWith({ "libs/user/package.json": UNSHIPPED });
  const npm = registry(answeringAfter(statuses));
  const found = yield* missingVersions(root, "change").pipe(
    Effect.provideService(HttpClient.HttpClient, npm),
    TestClock.withLive,
  );
  return pipe(
    found,
    Arr.map(({ dependency, reason }) => `${dependency} ${reason}`),
  );
});

/** @hime5 msch.published-dependencies.test.unavailable */
const UNAVAILABLE = 503;

/** @hime5 msch.published-dependencies.test.forbidden */
const FORBIDDEN = 403;

/** @hime5 msch.published-dependencies.test.missing */
const MISSING =
  "@example-org/zed@^9.0.0 is not on npm. Publish it first, or lower the range to a version that is.";

/** @hime5 msch.published-dependencies.test.unchecked */
const UNCHECKED = `@example-org/zed@^9.0.0 could not be checked (StatusCode: non 2xx status code (${String(FORBIDDEN)} GET https://registry.npmjs.org/@example-org%2fzed)). Check it by hand or rerun where npm is reachable.`;

/** @hime5 msch.published-dependencies.test.reports-refusals */
const reportsWhatItCouldNotLookUp = Effect.gen(function* reportsWhatItCouldNotLookUp() {
  const answered = yield* reasonsAfter([]);
  const recovered = yield* reasonsAfter([UNAVAILABLE]);
  const refused = yield* reasonsAfter([FORBIDDEN]);

  expect({ answered, recovered, refused }).toStrictEqual({
    answered: [MISSING],
    recovered: [MISSING],
    refused: [UNCHECKED],
  });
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

  it.effect(
    "asks npm again after a hiccup and reports a range that npm did not answer for",
    () => reportsWhatItCouldNotLookUp,
  );
});
