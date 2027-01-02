import { referenceOf } from "@r_masseater/y8-rules";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as Arr, ConfigProvider, Effect, Option, Record as Rec, String as Str } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import type { HttpClientRequest } from "effect/http";
import { constantFrom } from "fast-check";

import { resolveReference } from "./resolve-reference.ts";
import type { Outcome } from "./resolve-reference.ts";

/** @hime5 msch.test.resolve-reference.runs */
const RUNS = 100;

/** @hime5 msch.test.resolve-reference.replay-seed */
const REPLAY_SEED = 1;

/** @hime5 msch.test.resolve-reference.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [REPLAY_SEED];

/** @hime5 msch.test.resolve-reference.authority */
const AUTHORITY = "libs/msch/AGENTS.md and repository#2373";

/** @hime5 msch.test.resolve-reference.not-found */
const NOT_FOUND = 404;

/** @hime5 msch.test.resolve-reference.forbidden */
const FORBIDDEN = 403;

/** @hime5 msch.test.resolve-reference.unavailable */
const UNAVAILABLE = 503;

const lines = (parts: readonly string[]): string => Arr.join(parts, "\n");

/** @hime5 msch.test.resolve-reference.source */
const SOURCE = lines([
  "export interface Config {",
  "  readonly name: string;",
  "}",
  "export const runCli = () => 1;",
  "",
]);

/** @hime5 msch.test.resolve-reference.rust */
const RUST = lines([
  "pub struct Config;",
  "impl Config {",
  "    pub fn validate(&self) {}",
  "}",
  "",
]);

const json = (body: unknown): Response => Response.json(body);

const repository = (fullName: string, archived = false): Response =>
  json({ full_name: fullName, archived, default_branch: "main" });

/** @hime5 msch.test.resolve-reference.routes */
const ROUTES: Readonly<Record<string, () => Response>> = {
  "api.github.com/repos/o/r": () => repository("o/r"),
  "api.github.com/repos/o/renamed": () => repository("o/new-name"),
  "api.github.com/repos/o/old": () => repository("o/old", true),
  "api.github.com/repos/o/down": () => new Response("", { status: UNAVAILABLE }),
  "api.github.com/repos/o/refused": () => new Response("", { status: FORBIDDEN }),
  "github.com/o/refused.git/info/refs": () => new Response(""),
  "raw.githubusercontent.com/o/refused/HEAD/src/a.ts": () => new Response(SOURCE),
  "raw.githubusercontent.com/o/refused/dev/src/a.ts": () => new Response(SOURCE),
  "api.github.com/repos/o/r/contents/libs/msch?ref=main": () => json([]),
  "api.github.com/repos/o/r/contents/src/a.ts?ref=main": () => new Response(SOURCE),
  "api.github.com/repos/o/r/contents/src/a.rs?ref=main": () => new Response(RUST),
  "api.github.com/repos/o/r/contents/src/b.ts?ref=dev": () => new Response(SOURCE),
  "api.github.com/repos/o/r/contents/data.json?ref=main": () => new Response("{}"),
  "registry.npmjs.org/effect": () =>
    json({
      "dist-tags": { latest: "2.0.0", next: "3.0.0-beta.1" },
      versions: { "1.0.0": { deprecated: "use 2" }, "2.0.0": {}, "3.0.0-beta.1": {} },
    }),
  "registry.npmjs.org/old-package": () =>
    json({
      "dist-tags": { latest: "1.0.0" },
      versions: { "1.0.0": { deprecated: "use new-package" } },
    }),
};

/** @hime5 msch.test.resolve-reference.reference-case */
interface ReferenceCase {
  readonly destination: string;
  readonly expectedKind: "found" | "broken" | "unchecked";
  readonly expectedSubstring: string;
}

/** @hime5 msch.test.resolve-reference.cases */
const CASES: readonly ReferenceCase[] = [
  { destination: "github:o/r", expectedKind: "found", expectedSubstring: "" },
  { destination: "github:o/r/libs/msch", expectedKind: "found", expectedSubstring: "" },
  { destination: "github:o/r/src/a.ts", expectedKind: "found", expectedSubstring: "" },
  {
    destination: "github:o/missing",
    expectedKind: "broken",
    expectedSubstring: "o/missing does not exist",
  },
  {
    destination: "github:o/r/libs/gone",
    expectedKind: "broken",
    expectedSubstring: "libs/gone does not exist on main of o/r",
  },
  {
    destination: "github:o/renamed",
    expectedKind: "broken",
    expectedSubstring: "has moved to o/new-name",
  },
  {
    destination: "github:o/old",
    expectedKind: "broken",
    expectedSubstring: "is archived",
  },
  { destination: "github:o/r/src/a.ts#Config", expectedKind: "found", expectedSubstring: "" },
  { destination: "github:o/r/src/a.ts#runCli", expectedKind: "found", expectedSubstring: "" },
  { destination: "github:o/r/src/a.ts#Config.name", expectedKind: "found", expectedSubstring: "" },
  {
    destination: "github:o/r/src/a.ts#Missing",
    expectedKind: "broken",
    expectedSubstring: "declares no Missing",
  },
  {
    destination: "github:o/r/src/a.rs#Config.validate",
    expectedKind: "found",
    expectedSubstring: "",
  },
  {
    destination: "github:o/r/data.json#key",
    expectedKind: "broken",
    expectedSubstring: "not a file msch can read",
  },
  { destination: "npm:effect", expectedKind: "found", expectedSubstring: "" },
  {
    destination: "npm:old-package",
    expectedKind: "broken",
    expectedSubstring: "deprecated: use new-package",
  },
  {
    destination: "npm:nothing",
    expectedKind: "broken",
    expectedSubstring: "is not published on npm",
  },
  { destination: "npm:effect@2.0.0", expectedKind: "found", expectedSubstring: "" },
  { destination: "npm:effect@latest", expectedKind: "found", expectedSubstring: "" },
  { destination: "npm:effect@next", expectedKind: "found", expectedSubstring: "" },
  {
    destination: "npm:effect@1.0.0",
    expectedKind: "broken",
    expectedSubstring: "effect@1.0.0 is deprecated: use 2",
  },
  {
    destination: "npm:effect@9.9.9",
    expectedKind: "broken",
    expectedSubstring: "effect@9.9.9 is not published on npm",
  },
  {
    destination: "npm:effect@unknown",
    expectedKind: "broken",
    expectedSubstring: "effect@unknown is not published on npm",
  },
  {
    destination: "github:o/down",
    expectedKind: "unchecked",
    expectedSubstring: "the lookup answered HTTP 503",
  },
  { destination: "github:o/refused", expectedKind: "found", expectedSubstring: "" },
  { destination: "github:o/refused/src/a.ts#Config", expectedKind: "found", expectedSubstring: "" },
  {
    destination: "https://github.com/o/refused/blob/dev/src/a.ts",
    expectedKind: "found",
    expectedSubstring: "",
  },
  {
    destination: "github:o/refused/src/a.ts#Missing",
    expectedKind: "broken",
    expectedSubstring: "declares no Missing",
  },
  {
    destination: "github:o/refused/libs/gone",
    expectedKind: "unchecked",
    expectedSubstring: "the lookup answered HTTP 403",
  },
  {
    destination: "https://github.com/o/r/blob/dev/src/b.ts",
    expectedKind: "found",
    expectedSubstring: "",
  },
  {
    destination: "https://github.com/o/r/blob/main/src/b.ts",
    expectedKind: "broken",
    expectedSubstring: "src/b.ts does not exist on main of o/r",
  },
  {
    destination: "https://github.com/o/r/tree/main",
    expectedKind: "found",
    expectedSubstring: "",
  },
];

const observedAt = (observations: readonly Observation[], checkpoint: string): unknown => {
  for (const entry of observations) {
    if (entry.checkpoint === checkpoint) {
      return entry.value;
    }
  }
  return { missingCheckpoint: checkpoint };
};

const checkResult = (
  observations: readonly Observation[],
  law: string,
  expected: unknown,
): Verdict => differs("result", law, observedAt(observations, "result"), expected) ?? pass;

const respond = (
  request: HttpClientRequest.HttpClientRequest,
): Effect.Effect<HttpClientResponse.HttpClientResponse> => {
  const { hostname, pathname, search } = new URL(request.url);
  const route = Rec.get(ROUTES, `${hostname}${pathname}${search}`).pipe(
    Option.orElse(() => Rec.get(ROUTES, `${hostname}${pathname}`)),
  );
  return Effect.succeed(
    HttpClientResponse.fromWeb(
      request,
      Option.match(route, {
        onNone: () => new Response("", { status: NOT_FOUND }),
        onSome: (answer) => answer(),
      }),
    ),
  );
};

const matchesExpectation = (outcome: Outcome, expectedSubstring: string): boolean => {
  if (outcome.kind === "found") {
    return Str.isEmpty(expectedSubstring);
  }
  return Str.includes(expectedSubstring)(outcome.reason);
};

const resolveDestination = (destination: string): Effect.Effect<Outcome> =>
  Option.match(referenceOf(destination), {
    onNone: (): Effect.Effect<Outcome> =>
      Effect.die(new Error(`Invalid reference: ${destination}`)),
    onSome: (reference): Effect.Effect<Outcome> =>
      resolveReference(reference).pipe(
        Effect.provideService(HttpClient.HttpClient, HttpClient.make(respond)),
        Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromEnvRecord({})),
      ),
  });

oracleProperty({
  id: "msch.check-references.resolve-reference-outcomes",
  owns: ["src/check-references/resolve-reference.ts#resolveReference"],
  law: {
    statement:
      "resolveReference classifies GitHub repo/path/branch/symbol pointers and npm package/tag/version pointers as found when present, broken on 404/rename/archive/missing-symbol/unsupported-extension/deprecation, and unchecked on upstream >=300 failures unless GitHub serves the same file without its API.",
    authority: AUTHORITY,
    limits: "Evaluated with an in-memory HttpClient across all GitHub and npm reference classes.",
  },
  histories: {
    arbitrary: constantFrom(...CASES),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => ({
    kind: plan.expectedKind,
    reasonMatches: true,
  }),
  driver: (plan, observe) =>
    resolveDestination(plan.destination).pipe(
      Effect.andThen((outcome) =>
        Effect.sync(() => {
          observe("result", {
            kind: outcome.kind,
            reasonMatches: matchesExpectation(outcome, plan.expectedSubstring),
          });
        }),
      ),
      Effect.runPromise,
    ),
  check: (_plan, observations, expected) =>
    checkResult(observations, "resolveReference GitHub and npm resolution contract", expected),
});
