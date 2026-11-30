import { layer } from "@effect/vitest";
import { Array as Arr, Clock, ConfigProvider, Effect, Option, Record as Rec, pipe } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import type { HttpClientRequest } from "effect/http";
import { TestClock } from "effect/testing";
import { expect } from "vite-plus/test";

import { changedRepositoryWith, fixtureLayer } from "#/shared/lib/repository.test.support.ts";

import { missingVersions } from "./published-dependencies.ts";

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

const withBase = ConfigProvider.fromUnknown({ VPA_BASE: "HEAD" });

const routes: Readonly<Record<string, readonly string[]>> = {
  "registry.npmjs.org/@r_masseater%2fok": ["1.0.0", "1.2.0"],
  "registry.npmjs.org/@r_masseater%2fzed": ["1.0.0"],
  "registry.npmjs.org/@r_masseater%2fmerged": ["0.1.0"],
  "registry.npmjs.org/@r_masseater%2fsibling": ["1.0.0"],
  "npm.example.test/@example-org%2fok": ["1.0.0", "1.2.0"],
  "npm.example.test/@example-org%2fzed": ["1.0.0"],
};

const versionsOf = (found: readonly string[]): Readonly<Record<string, unknown>> =>
  Rec.fromEntries(
    pipe(
      found,
      Arr.map((version) => [version, {}] as const),
    ),
  );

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

const PUBLISH_WINDOW_MS = 7_200_000;
const MINUTE_MS = 60_000;

const repository = changedRepositoryWith(
  {
    "pnpm-workspace.yaml":
      'packages:\n  - "libs/*"\ncatalog:\n  "@r_masseater/zed": 9.0.0\n  "@r_masseater/sibling": ^2.0.0\n',
    "libs/merged/package.json": manifest("@r_masseater/merged", "0.2.0", {}),
    "libs/sibling/package.json": manifest("@r_masseater/sibling", "2.0.0", {}),
    "libs/bumped/package.json": manifest("@r_masseater/bumped", "1.0.0", {}),
    "libs/user/package.json": manifest("@r_masseater/user", "1.0.0", {
      "@r_masseater/merged": "workspace:*",
      "@r_masseater/bumped": "workspace:*",
      "@r_masseater/sibling": "catalog:",
      "@r_masseater/zed": "catalog:",
      "@r_masseater/ok": "^1.0.0",
      effect: "^4.0.0",
    }),
  },
  { "libs/bumped/package.json": manifest("@r_masseater/bumped", "1.1.0", {}) },
);

const ownRegistryRepository = changedRepositoryWith(
  {
    "vite.config.ts":
      'export default { msch: { packages: { scope: "@example-org", registry: "https://npm.example.test" } } };\n',
    "pnpm-workspace.yaml": 'packages:\n  - "libs/*"\n',
    "libs/user/package.json": manifest("@example-org/user", "1.0.0", {
      "@example-org/ok": "^1.0.0",
      "@example-org/zed": "9.0.0",
      "@r_masseater/zed": "9.0.0",
    }),
  },
  { "README.md": "# fixture\n" },
);

const missingIn = Effect.fn("missingIn")(function* missingIn(
  fixture: typeof repository,
  elapsed: number,
) {
  const root = yield* fixture;
  const committed = yield* TestClock.withLive(Clock.currentTimeMillis);
  yield* TestClock.setTime(committed + elapsed);
  const found = yield* missingVersions(root).pipe(
    Effect.provideService(ConfigProvider.ConfigProvider, withBase),
    Effect.provideService(HttpClient.HttpClient, HttpClient.make(respond)),
  );
  return pipe(
    found,
    Arr.map(({ file, dependency }) => `${file} ${dependency}`),
  );
});

const missingAfter = (elapsed: number): ReturnType<typeof missingIn> =>
  missingIn(repository, elapsed);

const looksUpOwnScopeInTheConfiguredRegistry = Effect.gen(
  function* looksUpOwnScopeInTheConfiguredRegistry() {
    const found = yield* missingIn(ownRegistryRepository, MINUTE_MS);
    expect(found).toStrictEqual(["libs/user/package.json @example-org/zed@9.0.0"]);
  },
);

const waitsForVersionsInFlight = Effect.gen(function* waitsForVersionsInFlight() {
  const found = yield* missingAfter(MINUTE_MS);
  expect(found).toStrictEqual(["libs/user/package.json @r_masseater/zed@9.0.0"]);
});

const reportsVersionsPublishNeverShipped = Effect.gen(function* reportsOverdue() {
  const found = yield* missingAfter(PUBLISH_WINDOW_MS + MINUTE_MS);
  expect(found).toStrictEqual([
    "libs/user/package.json @r_masseater/merged@0.2.0",
    "libs/user/package.json @r_masseater/sibling@^2.0.0",
    "libs/user/package.json @r_masseater/zed@9.0.0",
  ]);
});

layer(fixtureLayer)("published dependencies", (it) => {
  it.effect(
    "reports only ranges nothing in the repository will publish while siblings are in flight",
    () => waitsForVersionsInFlight,
  );
  it.effect(
    "reports sibling versions still off npm once the publish window has passed",
    () => reportsVersionsPublishNeverShipped,
  );
  it.effect(
    "looks up the scope and registry of msch.packages in the root vite.config.ts",
    () => looksUpOwnScopeInTheConfiguredRegistry,
  );
});
