import { it } from "@effect/vitest";
import { referenceOf } from "@r_masseater/y8";
import { Array as Arr, Effect, Option, Record as Rec } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import type { HttpClientRequest } from "effect/http";
import { expect } from "vite-plus/test";

import { resolveReference } from "./resolve-reference.ts";
import type { Outcome } from "./resolve-reference.ts";

/**
 * Outcome text of a reference whose target exists.
 * @hime5 msch.test.resolve-reference.found
 */
const FOUND = "found";

/** Joins lines into the text of a fixture file. */
const lines = (parts: readonly string[]): string => Arr.join(parts, "\n");

/**
 * TypeScript file served by the fake GitHub, declaring an interface with a field and a function.
 * @hime5 msch.test.resolve-reference.source
 */
const SOURCE = lines([
  "export interface Config {",
  "  readonly name: string;",
  "}",
  "export const runCli = () => 1;",
  "",
]);

/**
 * Rust file served by the fake GitHub, declaring a struct with a method.
 * @hime5 msch.test.resolve-reference.rust
 */
const RUST = lines([
  "pub struct Config;",
  "impl Config {",
  "    pub fn validate(&self) {}",
  "}",
  "",
]);

/** Answers a fake request with a JSON body. */
const json = (body: unknown): Response => Response.json(body);

/** Answer of the fake GitHub API describing a repository, optionally archived. */
const repository = (fullName: string, archived = false): Response =>
  json({ full_name: fullName, archived, default_branch: "main" });

/**
 * Fake answers of GitHub and npm registries, keyed by host and path, that the references resolve
 * against.
 * @hime5 msch.test.resolve-reference.routes
 */
const routes: Readonly<Record<string, () => Response>> = {
  "api.github.com/repos/o/r": () => repository("o/r"),
  "api.github.com/repos/o/renamed": () => repository("o/new-name"),
  "api.github.com/repos/o/old": () => repository("o/old", true),
  "api.github.com/repos/o/down": () => new Response("", { status: 503 }),
  "api.github.com/repos/o/r/contents/libs/msch": () => json([]),
  "api.github.com/repos/o/r/contents/src/a.ts": () => new Response(SOURCE),
  "api.github.com/repos/o/r/contents/src/a.rs": () => new Response(RUST),
  "api.github.com/repos/o/r/contents/src/b.ts?ref=dev": () => new Response(SOURCE),
  "api.github.com/repos/o/r/contents/data.json": () => new Response("{}"),
  "registry.npmjs.org/effect": () =>
    json({
      "dist-tags": { latest: "2.0.0", next: "3.0.0-beta.1" },
      versions: { "1.0.0": { deprecated: "use 2" }, "2.0.0": {}, "3.0.0-beta.1": {} },
    }),
  "npm.example.test/@example-org%2ftool": () =>
    json({ "dist-tags": { latest: "1.0.0" }, versions: { "1.0.0": {} } }),
  "registry.npmjs.org/old-package": () =>
    json({
      "dist-tags": { latest: "1.0.0" },
      versions: { "1.0.0": { deprecated: "use new-package" } },
    }),
};

/** Fake HTTP client that answers from the route table and returns 404 for anything else. */
const respond = (
  request: HttpClientRequest.HttpClientRequest,
): Effect.Effect<HttpClientResponse.HttpClientResponse> => {
  const { hostname, pathname, search } = new URL(request.url);
  const route = Rec.get(routes, `${hostname}${pathname}`).pipe(
    Option.orElse(() => Rec.get(routes, `${hostname}${pathname}${search}`)),
  );
  return Effect.succeed(
    HttpClientResponse.fromWeb(
      request,
      Option.match(route, {
        onNone: () => new Response("", { status: 404 }),
        onSome: (answer) => answer(),
      }),
    ),
  );
};

/** Turns a resolution outcome into text that assertions compare. */
const describe = (outcome: Outcome): string => {
  if (outcome.kind === "found") {
    return FOUND;
  }
  return `${outcome.kind}: ${outcome.reason}`;
};

/** Resolves one link destination against the fake registries and describes the outcome. */
const outcomeOf = (destination: string): Effect.Effect<string> =>
  Option.match(referenceOf(destination), {
    onNone: () => Effect.succeed("not a reference"),
    onSome: (reference) =>
      resolveReference(reference).pipe(
        Effect.map(describe),
        Effect.provideService(HttpClient.HttpClient, HttpClient.make(respond)),
      ),
  });

/** Resolves several link destinations in order and describes each outcome. */
const resolved = (destinations: readonly string[]): Effect.Effect<readonly string[]> =>
  Effect.forEach(destinations, (destination) => outcomeOf(destination), { concurrency: 1 });

it.effect("finds a repository, a directory and a file", () =>
  Effect.gen(function* findsPresent() {
    const outcomes = yield* resolved(["github:o/r", "github:o/r/libs/msch", "github:o/r/src/a.ts"]);

    expect(outcomes).toStrictEqual([FOUND, FOUND, FOUND]);
  }),
);

it.effect("reports a missing repository, path, rename and archive", () =>
  Effect.gen(function* reportsStale() {
    const outcomes = yield* resolved([
      "github:o/missing",
      "github:o/r/libs/gone",
      "github:o/renamed",
      "github:o/old",
    ]);

    expect(outcomes).toStrictEqual([
      expect.stringContaining("broken: o/missing does not exist"),
      expect.stringContaining("broken: libs/gone does not exist on main of o/r"),
      expect.stringContaining("has moved to o/new-name"),
      expect.stringContaining("is archived"),
    ]);
  }),
);

it.effect("reads declared symbols from the file", () =>
  Effect.gen(function* readsSymbols() {
    const outcomes = yield* resolved([
      "github:o/r/src/a.ts#Config",
      "github:o/r/src/a.ts#runCli",
      "github:o/r/src/a.ts#Config.name",
      "github:o/r/src/a.ts#Missing",
      "github:o/r/src/a.rs#Config.validate",
      "github:o/r/data.json#key",
    ]);

    expect(outcomes).toStrictEqual([
      FOUND,
      FOUND,
      FOUND,
      expect.stringContaining("declares no Missing"),
      FOUND,
      expect.stringContaining("not a file msch can read"),
    ]);
  }),
);

it.effect("checks npm packages", () =>
  Effect.gen(function* checksNpm() {
    const outcomes = yield* resolved(["npm:effect", "npm:old-package", "npm:nothing"]);

    expect(outcomes).toStrictEqual([
      FOUND,
      expect.stringContaining("deprecated: use new-package"),
      expect.stringContaining("is not published on npm"),
    ]);
  }),
);

it.effect("checks the version of an npm package", () =>
  Effect.gen(function* checksVersion() {
    const outcomes = yield* resolved([
      "npm:effect@2.0.0",
      "npm:effect@latest",
      "npm:effect@next",
      "npm:effect@1.0.0",
      "npm:effect@9.9.9",
      "npm:effect@unknown",
    ]);

    expect(outcomes).toStrictEqual([
      FOUND,
      FOUND,
      FOUND,
      expect.stringContaining("effect@1.0.0 is deprecated: use 2"),
      expect.stringContaining("effect@9.9.9 is not published on npm"),
      expect.stringContaining("effect@unknown is not published on npm"),
    ]);
  }),
);

it.effect("leaves a failed lookup unchecked", () =>
  Effect.gen(function* leavesUnchecked() {
    const outcomes = yield* resolved(["github:o/down"]);

    expect(outcomes).toStrictEqual([
      expect.stringContaining("unchecked: the lookup answered HTTP 503"),
    ]);
  }),
);

it.effect("checks a link that names a branch on that branch", () =>
  Effect.gen(function* checksBranchLink() {
    const outcomes = yield* resolved([
      "https://github.com/o/r/blob/dev/src/b.ts",
      "https://github.com/o/r/blob/main/src/b.ts",
      "https://github.com/o/r/tree/main",
    ]);

    expect(outcomes).toStrictEqual([
      FOUND,
      expect.stringContaining("src/b.ts does not exist on main of o/r"),
      FOUND,
    ]);
  }),
);
