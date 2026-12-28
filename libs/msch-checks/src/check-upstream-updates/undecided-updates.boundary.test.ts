import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Option, Record as Rec, String as Str, pipe } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import type { HttpClientRequest } from "effect/http";
import { expect } from "vite-plus/test";

import { undecidedUpdates } from "./undecided-updates.ts";

const json = (body: unknown): Response => Response.json(body);

/** @hime5 msch.test.undecided-updates.commit */
const COMMIT = "003f8b2d5e6a7c9014b3d2f1e0a9c8b7d6e5f4a30b1c";

const refs = (names: readonly string[]): string =>
  pipe(
    names,
    Arr.map((name) => `${COMMIT} ${name}`),
    Arr.join("\n"),
  );

/** @hime5 msch.test.undecided-updates.routes */
const routes: Readonly<Record<string, () => Response>> = {
  "registry.npmjs.org/markdownlint": () =>
    json({
      "dist-tags": { latest: "0.43.0" },
      versions: { "0.42.2": {}, "0.43.0": {}, "0.44.0-beta.1": {} },
    }),
  "registry.npmjs.org/steiger": () =>
    json({ "dist-tags": { latest: "0.10.0" }, versions: { "0.10.0": {} } }),
  "github.com/rhysd/actionlint.git/info/refs": () =>
    new Response(
      refs(["refs/heads/v1.8.0", "refs/tags/v1.7.12", "refs/tags/v1.7.13", "refs/tags/v1.7.13^{}"]),
    ),
  "github.com/koalaman/shellcheck.git/info/refs": () =>
    new Response(
      refs(["refs/tags/latest", "refs/tags/v0.11.0\0multi_ack side-band\r", "refs/tags/v0.9.0"]),
    ),
};

const respond = (
  request: HttpClientRequest.HttpClientRequest,
): Effect.Effect<HttpClientResponse.HttpClientResponse> => {
  const { hostname, pathname } = new URL(request.url);
  const route = Rec.get(routes, `${hostname}${pathname}`);
  const answer = Option.match(route, {
    onNone: () => new Response("", { status: 404 }),
    onSome: (respondWith) => respondWith(),
  });
  return Effect.succeed(HttpClientResponse.fromWeb(request, answer));
};

const record = (reviewed: string): string =>
  `{ "reviewed": "${reviewed}", "verdict": "adopted", "reason": "Fixtures come from it." }`;

/** @hime5 msch.test.undecided-updates.reports-only-what-is-not-decided */
const reportsOnlyWhatIsNotDecided = Effect.gen(function* reportsOnlyWhatIsNotDecided() {
  const files = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith({
    "libs/a/package.json": Arr.join(
      [
        "{",
        '  "name": "a",',
        '  "upstream": {',
        `    "npm:markdownlint": ${record("0.42.2")},`,
        `    "npm:steiger": ${record("0.10.0")},`,
        `    "github:rhysd/actionlint": ${record("1.7.12")},`,
        `    "github:koalaman/shellcheck": ${record("0.9.0")},`,
        `    "github:gone/gone": ${record("1.0.0")}`,
        "  }",
        "}",
        "",
      ],
      "\n",
    ),
  });
  const updates = yield* undecidedUpdates(root).pipe(
    Effect.provideService(HttpClient.HttpClient, HttpClient.make(respond)),
  );

  expect(
    pipe(
      updates,
      Arr.map(
        ({ file, upstream, outcome, detail }) =>
          `${files.relative(root, file)} ${upstream} ${outcome} ${detail}`,
      ),
      Arr.sortWith((line) => line, Str.Order),
    ),
  ).toStrictEqual([
    expect.stringContaining("libs/a/package.json github:gone/gone unchecked"),
    "libs/a/package.json github:koalaman/shellcheck undecided 1 newer, the latest is 0.11.0",
    "libs/a/package.json github:rhysd/actionlint undecided 1 newer, the latest is 1.7.13",
    "libs/a/package.json npm:markdownlint undecided 1 newer, the latest is 0.43.0",
  ]);
});

layer(fixtureLayer)("an upstream release after the verdict is reported", (it) => {
  it.effect("reports undecided and unchecked upstreams only", () => reportsOnlyWhatIsNotDecided);
});
