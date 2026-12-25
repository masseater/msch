import { layerTest } from "@effect/platform-node/NodeHttpServer";
import { layer as nodeServicesLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import {
  FixtureFiles,
  fixtureLayer,
  gitRepositoryWith,
} from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Cause, Effect, Layer, String as Str, pipe } from "effect";
import { HttpServer, HttpServerRequest, HttpServerResponse } from "effect/http";
import { expect } from "vite-plus/test";

import { checkOverrides } from "./overrides.ts";

/** @hime5 msch.test.overrides.vendored */
const VENDORED = {
  "vendor/dependent/package.json":
    '{ "name": "dependent", "version": "1.0.0", "peerDependencies": { "peer": "^1.0.0" } }\n',
  "vendor/peer/package.json": '{ "name": "peer", "version": "2.0.0" }\n',
} as const;

/** @hime5 msch.test.overrides.packages */
const PACKAGES = {
  ...VENDORED,
  "package.json":
    '{ "private": true, "dependencies": { "dependent": "file:vendor/dependent", "peer": "file:vendor/peer" } }\n',
} as const;

/** @hime5 msch.test.overrides.unresolvable */
const UNRESOLVABLE = {
  "package.json": '{ "private": true, "dependencies": { "absent": "file:vendor/absent" } }\n',
  "pnpm-workspace.yaml": 'packages:\n  - libs/*\noverrides:\n  "absent>peer": "-"\n',
} as const;

/** @hime5 msch.test.overrides.hidden-peer */
const HIDDEN_PEER = "dependent>peer";

/** @hime5 msch.test.overrides.refused */
const REFUSED = 403;

/** @hime5 msch.test.overrides.registries */
const REGISTRIES = { answering: "/answering/", refusing: "/refusing/" } as const;

/** @hime5 msch.test.overrides.npm */
const npm = HttpServer.serve(
  HttpServerRequest.HttpServerRequest.pipe(
    Effect.map(({ url }) => {
      if (Str.startsWith(REGISTRIES.refusing)(url)) {
        return HttpServerResponse.text("{}", { status: REFUSED });
      }
      return HttpServerResponse.text("{}");
    }),
  ),
).pipe(Layer.provideMerge(layerTest));

const asking = (
  registry: string,
): Effect.Effect<Readonly<Record<string, string>>, never, HttpServer.HttpServer> =>
  HttpServer.addressFormattedWith((address) =>
    Effect.succeed({ ".npmrc": `registry=${address}${registry}\nfetch-retries=0\n` }),
  );

const overriding = (override: string): Readonly<Record<string, string>> => ({
  "pnpm-workspace.yaml": `packages:\n  - libs/*\noverrides:\n  "${override}": "-"\n`,
});

const rulesIn = Effect.fn(function* rulesIn(root: string) {
  const problems = yield* checkOverrides(root);
  return pipe(
    problems,
    Arr.map((problem) => problem.rule),
  );
});

const rulesFor = Effect.fn(function* rulesFor(override: string) {
  const registry = yield* asking(REGISTRIES.answering);
  const root = yield* gitRepositoryWith({ ...PACKAGES, ...registry, ...overriding(override) });
  return yield* rulesIn(root);
});

/** @hime5 msch.test.overrides.fails-without-an-audit */
const failsWithoutAnAudit = Effect.gen(function* failsWithoutAnAudit() {
  const registry = yield* asking(REGISTRIES.refusing);
  const root = yield* gitRepositoryWith({ ...PACKAGES, ...registry, ...overriding(HIDDEN_PEER) });
  const failure = yield* Effect.flip(checkOverrides(root));

  expect(Cause.pretty(Cause.fail(failure))).toContain("The audit endpoint");
});

/** @hime5 msch.test.overrides.keeps-for-an-unstaged-workspace */
const keepsForAnUnstagedWorkspace = Effect.gen(function* keepsForAnUnstagedWorkspace() {
  const fixtures = yield* FixtureFiles;
  const registry = yield* asking(REGISTRIES.answering);
  const root = yield* gitRepositoryWith({
    ...VENDORED,
    ...registry,
    ...overriding(HIDDEN_PEER),
    "package.json": '{ "private": true }\n',
  });
  yield* fixtures.writeFile(
    `${root}/libs/app/package.json`,
    '{ "name": "app", "private": true, "dependencies": { "dependent": "file:../../vendor/dependent", "peer": "file:../../vendor/peer" } }\n',
  );
  const rules = yield* rulesIn(root);

  expect(rules).toStrictEqual([]);
});

layer(Layer.mergeAll(fixtureLayer, nodeServicesLayer, npm))("checkOverrides", (it) => {
  it.effect("keeps an override that hides an unmet peer", () =>
    Effect.gen(function* keepsNeeded() {
      const rules = yield* rulesFor(HIDDEN_PEER);

      expect(rules).toStrictEqual([]);
    }),
  );

  it.effect("flags an override that changes nothing", () =>
    Effect.gen(function* flagsUnused() {
      const rules = yield* rulesFor("dependent>absent");

      expect(rules).toStrictEqual(["unused-override"]);
    }),
  );

  it.effect(
    "keeps an override that only a workspace needs which is not staged yet",
    () => keepsForAnUnstagedWorkspace,
  );

  it.effect(
    "fails when npm gives no audit, instead of judging without its advisories",
    () => failsWithoutAnAudit,
  );

  it.effect("fails with what pnpm printed when the workspace cannot be resolved", () =>
    Effect.gen(function* reportsPnpm() {
      const root = yield* gitRepositoryWith(UNRESOLVABLE);
      const failure = yield* Effect.flip(checkOverrides(root));

      expect(Cause.pretty(Cause.fail(failure))).toContain("vendor/absent");
    }),
  );
});
