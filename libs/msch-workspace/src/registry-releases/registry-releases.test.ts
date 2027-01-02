import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as Arr, Boolean as Bool, Effect, Exit, Record as Rec, pipe } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import type { HttpClientRequest } from "effect/http";
import { boolean, constantFrom, record } from "fast-check";

import { registryRelease } from "./registry-releases.ts";

/** @hime5 msch.test.registry-releases.runs */
const RUNS = 100;

/** @hime5 msch.test.registry-releases.replay-seed */
const REPLAY_SEED = 1;

/** @hime5 msch.test.registry-releases.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [REPLAY_SEED];

/** @hime5 msch.test.registry-releases.not-found */
const NOT_FOUND = 404;

/** @hime5 msch.test.registry-releases.unavailable */
const UNAVAILABLE = 503;

/** @hime5 msch.test.registry-releases.authority */
const AUTHORITY = "libs/msch/AGENTS.md and repository#2373";

/** @hime5 msch.test.registry-releases.scenarios */
const SCENARIOS = ["not-found", "unavailable", "published"] as const;

type Scenario = (typeof SCENARIOS)[number];

/** @hime5 msch.test.registry-releases.plan */
interface ReleasePlan {
  readonly scenario: Scenario;
  readonly latestIsPrerelease: boolean;
  readonly hasNextTag: boolean;
  readonly hasCanaryTag: boolean;
  readonly hasDeps: boolean;
}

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

const latestVersionOf = (plan: ReleasePlan): string =>
  Bool.match(plan.latestIsPrerelease, {
    onFalse: () => "1.9.0",
    onTrue: () => "2.0.0-beta.88",
  });

const depsManifestOf = (hasDeps: boolean): Readonly<Record<string, unknown>> =>
  Bool.match(hasDeps, {
    onFalse: () => ({}),
    onTrue: () => ({ dependencies: { effect: "^4" } }),
  });

const versionEntryFor = (
  isLatest: boolean,
  deps: Readonly<Record<string, unknown>>,
): Readonly<Record<string, unknown>> =>
  Bool.match(isLatest, {
    onFalse: () => ({}),
    onTrue: () => deps,
  });

const packumentFor = (plan: ReleasePlan): Readonly<Record<string, unknown>> => {
  const latestVersion = latestVersionOf(plan);
  const deps = depsManifestOf(plan.hasDeps);
  const tags: Record<string, string> = {
    latest: latestVersion,
    "pipeline-v2-test": "2.0.0-pipeline-v2-test",
  };
  if (plan.hasNextTag) {
    tags["next"] = "2.0.0-beta.72";
  }
  if (plan.hasCanaryTag) {
    tags["canary"] = "2.0.0-canary.1";
  }
  return {
    "dist-tags": tags,
    versions: {
      "1.0.0": {},
      "1.9.0": versionEntryFor(latestVersion === "1.9.0", deps),
      "2.0.0-beta.72": {},
      "2.0.0-beta.87": {},
      "2.0.0-beta.88": versionEntryFor(latestVersion === "2.0.0-beta.88", deps),
      "2.0.0-beta.test-export-fix-3": {},
      "2.0.0-cli-shim.1": {},
      "2.0.0-pipeline-v2-test": {},
      "2.0.0-canary.1": {},
    },
  };
};

const responseFor = (plan: ReleasePlan): Response => {
  if (plan.scenario === "not-found") {
    return new Response("", { status: NOT_FOUND });
  }
  if (plan.scenario === "unavailable") {
    return new Response("", { status: UNAVAILABLE });
  }
  return Response.json(packumentFor(plan));
};

const optionalVersion = (enabled: boolean, version: string): readonly string[] =>
  Bool.match(enabled, {
    onFalse: (): readonly string[] => [],
    onTrue: (): readonly string[] => [version],
  });

const expectedDepsOf = (hasDeps: boolean): Readonly<Record<string, string>> =>
  Bool.match(hasDeps, {
    onFalse: (): Readonly<Record<string, string>> => Rec.empty(),
    onTrue: (): Readonly<Record<string, string>> => ({ effect: "^4" }),
  });

/** @hime5 msch.test.registry-releases.plan-arb */
const planArb = record({
  scenario: constantFrom(...SCENARIOS),
  latestIsPrerelease: boolean(),
  hasNextTag: boolean(),
  hasCanaryTag: boolean(),
  hasDeps: boolean(),
});

oracleProperty({
  id: "msch.registry-releases.npm-versions-and-prerelease-filtering",
  owns: ["src/registry-releases/registry-releases.ts#registryRelease"],
  law: {
    statement:
      "registryRelease answers empty release metadata on HTTP 404, fails on non-404 errors, and for published npm packuments keeps every stable version plus only prereleases pointed to by standard dist-tags (latest/next/alpha/beta/rc), ignoring canary or untagged prerelease builds while reading latestDependencies from dist-tags.latest.",
    authority: AUTHORITY,
    limits: "Evaluated over generated npm packument shapes with an in-memory HttpClient.",
  },
  histories: {
    arbitrary: planArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => {
    if (plan.scenario === "unavailable") {
      return { ok: false };
    }
    if (plan.scenario === "not-found") {
      return { ok: true, versions: [], latestDependencies: {} };
    }
    const expectedVersions = pipe(
      [
        "1.0.0",
        "1.9.0",
        ...optionalVersion(plan.hasNextTag, "2.0.0-beta.72"),
        ...optionalVersion(plan.latestIsPrerelease, "2.0.0-beta.88"),
      ],
      Arr.dedupe,
    );
    return {
      ok: true,
      versions: expectedVersions,
      latestDependencies: expectedDepsOf(plan.hasDeps),
    };
  },
  driver: (plan, observe) =>
    registryRelease("npm", "@example/pkg").pipe(
      Effect.provideService(
        HttpClient.HttpClient,
        HttpClient.make((request: HttpClientRequest.HttpClientRequest) =>
          Effect.succeed(HttpClientResponse.fromWeb(request, responseFor(plan))),
        ),
      ),
      Effect.exit,
      Effect.andThen((exit) =>
        Effect.sync(() => {
          observe(
            "result",
            Exit.match(exit, {
              onFailure: () => ({ ok: false }),
              onSuccess: (release) => ({
                ok: true,
                versions: release.versions,
                latestDependencies: release.latestDependencies,
              }),
            }),
          );
        }),
      ),
      Effect.runPromise,
    ),
  check: (_plan, observations, expected) =>
    checkResult(
      observations,
      "npm registryRelease 404/error handling and standard dist-tag prerelease filtering",
      expected,
    ),
});
