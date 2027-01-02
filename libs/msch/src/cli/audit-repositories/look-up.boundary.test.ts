import { layer } from "@effect/vitest";
import { nodeServicesLayer } from "@r_masseater/repo-kit/node-repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Layer, pipe } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import { expect } from "vite-plus/test";

import { lookUp } from "./look-up.ts";

/** @hime5 msch.test.look-up.gone */
const GONE = 404;

const rulesOf = Effect.fn(function* rulesOf(root: string) {
  const found = yield* lookUp(root).pipe(
    Effect.provideService(
      HttpClient.HttpClient,
      HttpClient.make((request) =>
        Effect.succeed(HttpClientResponse.fromWeb(request, new Response("", { status: GONE }))),
      ),
    ),
  );
  return pipe(
    found,
    Arr.map(({ rule }) => rule),
  );
});

/** @hime5 msch.test.look-up.reports-what-changed-outside */
const reportsWhatChangedOutside = Effect.gen(function* reportsWhatChangedOutside() {
  const root = yield* gitRepositoryWith({
    "package.json": '{ "name": "fixture", "private": true }\n',
    "pnpm-workspace.yaml": "packages:\n  - libs/*\n",
    "README.md": "See [the guide](github:gone/gone/guide.md).\n",
    "libs/a/package.json":
      '{ "name": "a", "upstream": { "github:gone/gone": { "reviewed": "1.0.0", "verdict": "adopted", "reason": "Fixtures come from it." } } }\n',
  });
  const rules = yield* rulesOf(root);

  expect(rules).toStrictEqual(["undecided-upstream", "stale-reference"]);
});

layer(Layer.merge(fixtureLayer, nodeServicesLayer))("the lookups of a repository", (it) => {
  it.effect("report a link and an upstream that are gone", () => reportsWhatChangedOutside);
});
