import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import {
  Array as Arr,
  ConfigProvider,
  Effect,
  Exit,
  Fiber,
  Option,
  Predicate,
  Ref,
  Sink,
  Stream,
  String as Str,
  pipe,
} from "effect";
import { ChildProcessSpawner } from "effect/process";
import type { ChildProcess } from "effect/process";
import { TestClock } from "effect/testing";
import { constantFrom, integer, record } from "fast-check";

import { onNpm } from "./dependencies.ts";
import { untilVisible } from "./npm.ts";
import { released, releasedWithAssets } from "./plan.ts";
import { tagged, untaggedVersions } from "./tags.ts";

/** @hime5 msch.test.existence.runs */
const RUNS = 100;

/** @hime5 msch.test.existence.zero */
const ZERO = 0;

/** @hime5 msch.test.existence.one */
const ONE = 1;

/** @hime5 msch.test.existence.fake-pid */
const FAKE_PID = 42;

/** @hime5 msch.test.existence.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [ONE];

/** @hime5 msch.test.existence.authority */
const AUTHORITY = "libs/msch/AGENTS.md";

/** @hime5 msch.test.existence.repository */
const REPOSITORY = "example/ecosystems";

/** @hime5 msch.test.existence.npm-scenarios */
const NPM_SCENARIOS = [
  "exists",
  "not-found",
  "empty-success",
  "unauthorized",
  "forbidden",
  "rate-limited",
  "server-error",
  "network-error",
  "bad-engines",
  "malformed-json",
] as const;

type NpmScenario = (typeof NPM_SCENARIOS)[number];

/** @hime5 msch.test.existence.github-scenarios */
const GITHUB_SCENARIOS = [
  "exists",
  "not-found",
  "unauthorized",
  "forbidden",
  "rate-limited",
  "server-error",
  "network-error",
  "html-gateway",
] as const;

type GitHubScenario = (typeof GITHUB_SCENARIOS)[number];

/** @hime5 msch.test.existence.release-scenarios */
const RELEASE_SCENARIOS = [
  "exists-with-assets",
  "exists-without-assets",
  "not-found",
  "unauthorized",
  "forbidden",
  "rate-limited",
  "server-error",
  "network-error",
] as const;

type ReleaseScenario = (typeof RELEASE_SCENARIOS)[number];

/** @hime5 msch.test.existence.untagged-npm-scenarios */
const UNTAGGED_NPM_SCENARIOS = [
  "not-found",
  "single-version",
  "multiple-versions",
  "unauthorized",
  "rate-limited",
  "server-error",
  "network-error",
] as const;

type UntaggedNpmScenario = (typeof UNTAGGED_NPM_SCENARIOS)[number];

/** @hime5 msch.test.existence.untagged-tag-scenarios */
const UNTAGGED_TAG_SCENARIOS = ["exists", "not-found", "forbidden", "network-error"] as const;

type UntaggedTagScenario = (typeof UNTAGGED_TAG_SCENARIOS)[number];

/** @hime5 msch.test.existence.fake-process */
interface FakeProcess {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

/** @hime5 msch.test.existence.field-check */
interface FieldCheck {
  readonly observations: readonly Observation[];
  readonly checkpoint: string;
  readonly law: string;
  readonly expected: unknown;
}

/** @hime5 msch.test.existence.npm-plan */
interface NpmPlan {
  readonly scenario: NpmScenario;
}

/** @hime5 msch.test.existence.github-plan */
interface GitHubPlan {
  readonly scenario: GitHubScenario;
}

/** @hime5 msch.test.existence.release-plan */
interface ReleasePlan {
  readonly scenario: ReleaseScenario;
}

/** @hime5 msch.test.existence.untagged-plan */
interface UntaggedPlan {
  readonly npmScenario: UntaggedNpmScenario;
  readonly tagScenario: UntaggedTagScenario;
}

/** @hime5 msch.test.existence.encoder */
const ENCODER = new TextEncoder();

/** @hime5 msch.test.existence.npm-responses */
const NPM_RESPONSES: Readonly<Record<NpmScenario, FakeProcess>> = {
  exists: { code: ZERO, stdout: '"1.2.3"\n', stderr: "" },
  "not-found": {
    code: ONE,
    stdout: '{"error":{"code":"E404","summary":"Not Found"}}',
    stderr: "npm error code E404\n",
  },
  "empty-success": { code: ZERO, stdout: "", stderr: "" },
  unauthorized: {
    code: ONE,
    stdout: '{"error":{"code":"E401","summary":"Unauthorized"}}',
    stderr: "npm error code E401\n",
  },
  forbidden: {
    code: ONE,
    stdout: '{"error":{"code":"E403","summary":"Forbidden"}}',
    stderr: "npm error code E403\n",
  },
  "rate-limited": {
    code: ONE,
    stdout: '{"error":{"code":"E429","summary":"Too Many Requests"}}',
    stderr: "npm error code E429\n",
  },
  "server-error": {
    code: ONE,
    stdout: '{"error":{"code":"E503","summary":"Service Unavailable"}}',
    stderr: "npm error code E503\n",
  },
  "network-error": {
    code: ONE,
    stdout: "",
    stderr: "npm error network ENOTFOUND registry.npmjs.org\n",
  },
  "bad-engines": {
    code: ONE,
    stdout: '{"error":{"code":"EBADDEVENGINES","summary":"Invalid devEngines"}}',
    stderr: "npm error code EBADDEVENGINES\n",
  },
  "malformed-json": { code: ONE, stdout: "<html>502 Bad Gateway</html>", stderr: "" },
};

/** @hime5 msch.test.existence.github-responses */
const GITHUB_RESPONSES: Readonly<Record<GitHubScenario, FakeProcess>> = {
  exists: { code: ZERO, stdout: '{"ref":"refs/tags/msch-v1.0.0"}', stderr: "" },
  "not-found": {
    code: ONE,
    stdout: '{"message":"Not Found","status":"404"}',
    stderr: "gh: Not Found (HTTP 404)\n",
  },
  unauthorized: {
    code: ONE,
    stdout: '{"message":"Bad credentials","status":"401"}',
    stderr: "gh: Bad credentials (HTTP 401)\n",
  },
  forbidden: {
    code: ONE,
    stdout: '{"message":"API rate limit exceeded","status":"403"}',
    stderr: "gh: Forbidden (HTTP 403)\n",
  },
  "rate-limited": {
    code: ONE,
    stdout: '{"message":"Too Many Requests","status":"429"}',
    stderr: "gh: Too Many Requests (HTTP 429)\n",
  },
  "server-error": {
    code: ONE,
    stdout: '{"message":"Bad Gateway","status":"502"}',
    stderr: "gh: Bad Gateway (HTTP 502)\n",
  },
  "network-error": {
    code: ONE,
    stdout: "",
    stderr: "dial tcp: lookup api.github.com: no such host\n",
  },
  "html-gateway": { code: ONE, stdout: "<html>503 Service Unavailable</html>", stderr: "" },
};

/** @hime5 msch.test.existence.release-responses */
const RELEASE_RESPONSES: Readonly<Record<ReleaseScenario, FakeProcess>> = {
  "exists-with-assets": { code: ZERO, stdout: '{"id":1,"assets":[{"id":10}]}', stderr: "" },
  "exists-without-assets": { code: ZERO, stdout: '{"id":1,"assets":[]}', stderr: "" },
  "not-found": {
    code: ONE,
    stdout: '{"message":"Not Found","status":"404"}',
    stderr: "gh: Not Found (HTTP 404)\n",
  },
  unauthorized: {
    code: ONE,
    stdout: '{"message":"Bad credentials","status":"401"}',
    stderr: "gh: Bad credentials (HTTP 401)\n",
  },
  forbidden: {
    code: ONE,
    stdout: '{"message":"Forbidden","status":"403"}',
    stderr: "gh: Forbidden (HTTP 403)\n",
  },
  "rate-limited": {
    code: ONE,
    stdout: '{"message":"Too Many Requests","status":"429"}',
    stderr: "gh: Too Many Requests (HTTP 429)\n",
  },
  "server-error": {
    code: ONE,
    stdout: '{"message":"Internal Server Error","status":"500"}',
    stderr: "gh: Internal Server Error (HTTP 500)\n",
  },
  "network-error": { code: ONE, stdout: "", stderr: "dial tcp: connection reset by peer\n" },
};

/** @hime5 msch.test.existence.untagged-npm-responses */
const UNTAGGED_NPM_RESPONSES: Readonly<Record<UntaggedNpmScenario, FakeProcess>> = {
  "not-found": {
    code: ONE,
    stdout: '{"error":{"code":"E404","summary":"Not Found"}}',
    stderr: "npm error code E404\n",
  },
  "single-version": { code: ZERO, stdout: '"0.9.0"\n', stderr: "" },
  "multiple-versions": { code: ZERO, stdout: '["0.8.0","0.9.0","1.0.0"]\n', stderr: "" },
  unauthorized: {
    code: ONE,
    stdout: '{"error":{"code":"E401","summary":"Unauthorized"}}',
    stderr: "npm error code E401\n",
  },
  "rate-limited": {
    code: ONE,
    stdout: '{"error":{"code":"E429","summary":"Too Many Requests"}}',
    stderr: "npm error code E429\n",
  },
  "server-error": {
    code: ONE,
    stdout: '{"error":{"code":"E503","summary":"Service Unavailable"}}',
    stderr: "npm error code E503\n",
  },
  "network-error": { code: ONE, stdout: "", stderr: "npm error network ETIMEDOUT\n" },
};

/** @hime5 msch.test.existence.untagged-tag-responses */
const UNTAGGED_TAG_RESPONSES: Readonly<Record<UntaggedTagScenario, FakeProcess>> = {
  exists: { code: ZERO, stdout: '{"ref":"refs/tags/kit-v0.9.0"}', stderr: "" },
  "not-found": {
    code: ONE,
    stdout: '{"message":"Not Found","status":"404"}',
    stderr: "gh: Not Found (HTTP 404)\n",
  },
  forbidden: {
    code: ONE,
    stdout: '{"message":"Forbidden","status":"403"}',
    stderr: "gh: Forbidden (HTTP 403)\n",
  },
  "network-error": { code: ONE, stdout: "", stderr: "dial tcp: i/o timeout\n" },
};

const isStandard = Predicate.isTagged("StandardCommand");

const observedAt = (observations: readonly Observation[], checkpoint: string): unknown => {
  for (const entry of observations) {
    if (entry.checkpoint === checkpoint) {
      return entry.value;
    }
  }
  return { missingCheckpoint: checkpoint };
};

const checkField = ({ observations, checkpoint, law, expected }: FieldCheck): Verdict =>
  differs(checkpoint, law, observedAt(observations, checkpoint), expected) ?? pass;

const combineVerdicts = (verdicts: readonly Verdict[]): Verdict => {
  for (const verdict of verdicts) {
    if (verdict.kind === "violation") {
      return verdict;
    }
  }
  return pass;
};

const bytesOf = (text: string): Stream.Stream<Uint8Array> => {
  if (Str.isEmpty(text)) {
    return Stream.empty;
  }
  return Stream.make(ENCODER.encode(text));
};

const fakeHandle = ({
  code,
  stdout,
  stderr,
}: FakeProcess): ChildProcessSpawner.ChildProcessHandle => {
  const exitCode = ChildProcessSpawner.ExitCode(code);
  const reref: ChildProcessSpawner.Reref = Effect.void;
  return ChildProcessSpawner.makeHandle({
    pid: ChildProcessSpawner.ProcessId(FAKE_PID),
    exitCode: Effect.succeed(exitCode),
    exitStatus: Effect.succeed({ _tag: "Exited", code: exitCode }),
    isRunning: Effect.succeed(false),
    kill: () => Effect.void,
    stdin: Sink.drain,
    stdout: bytesOf(stdout),
    stderr: bytesOf(stderr),
    all: bytesOf(`${stdout}${stderr}`),
    getInputFd: () => Sink.drain,
    getOutputFd: () => Stream.empty,
    unref: Effect.succeed(reref),
  });
};

const argsOf = (command: ChildProcess.Command): readonly string[] => {
  if (!isStandard(command)) {
    return [];
  }
  return pipe(
    command.args,
    Arr.filter((word): word is string => Predicate.isString(word)),
  );
};

const streamsCaptured = (command: ChildProcess.Command): boolean => {
  if (!isStandard(command)) {
    return false;
  }
  return command.options.stdout !== "inherit" && command.options.stderr !== "inherit";
};

const recordingSpawner = (
  captured: Ref.Ref<boolean>,
  response: FakeProcess,
): ChildProcessSpawner.ChildProcessSpawner["Service"] =>
  ChildProcessSpawner.make((command) => {
    const handle = fakeHandle(response);
    return Ref.update(captured, (all) => all && streamsCaptured(command)).pipe(Effect.as(handle));
  });

const summarizeExit = <Value>(
  exit: Exit.Exit<Value, unknown>,
): Readonly<{ ok: boolean; value?: Value }> =>
  Exit.match(exit, {
    onFailure: () => ({ ok: false }),
    onSuccess: (value) => ({ ok: true, value }),
  });

const publishedVersionsExpected = (scenario: UntaggedNpmScenario): readonly string[] => {
  if (scenario === "single-version") {
    return ["0.9.0"];
  }
  return ["0.8.0", "0.9.0"];
};

const expectedUntagged = (
  plan: UntaggedPlan,
): Readonly<{ ok: boolean; value?: readonly string[] }> => {
  if (plan.npmScenario === "not-found") {
    return { ok: true, value: [] };
  }
  const npmFailed =
    plan.npmScenario !== "single-version" && plan.npmScenario !== "multiple-versions";
  const tagFailed = plan.tagScenario === "forbidden" || plan.tagScenario === "network-error";
  if (npmFailed || tagFailed) {
    return { ok: false };
  }
  if (plan.tagScenario === "exists") {
    return { ok: true, value: [] };
  }
  return { ok: true, value: publishedVersionsExpected(plan.npmScenario) };
};

/** @hime5 msch.test.existence.npm-plan-arb */
const npmPlanArb = record({ scenario: constantFrom(...NPM_SCENARIOS) });

/** @hime5 msch.test.existence.github-plan-arb */
const githubPlanArb = record({ scenario: constantFrom(...GITHUB_SCENARIOS) });

/** @hime5 msch.test.existence.release-plan-arb */
const releasePlanArb = record({ scenario: constantFrom(...RELEASE_SCENARIOS) });

/** @hime5 msch.test.existence.untagged-plan-arb */
const untaggedPlanArb = record({
  npmScenario: constantFrom(...UNTAGGED_NPM_SCENARIOS),
  tagScenario: constantFrom(...UNTAGGED_TAG_SCENARIOS),
});

/** @hime5 msch.test.existence.repo-config */
const repoConfig = ConfigProvider.fromEnvRecord({ GITHUB_REPOSITORY: REPOSITORY });

oracleProperty({
  id: "msch.publish-workspace.on-npm-existence",
  owns: ["src/publish-workspace/dependencies.ts#onNpm"],
  law: {
    statement:
      "onNpm captures stdout and stderr without inherit, returns true on matching JSON version, returns false only on E404 or empty exit-0 output, and fails immediately on every non-404 error or malformed response.",
    authority: AUTHORITY,
    limits:
      "Evaluated with an in-memory ChildProcessSpawner across 200, E404, and non-404 outcomes.",
  },
  histories: {
    arbitrary: npmPlanArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan: NpmPlan) => {
    if (plan.scenario === "exists") {
      return { captured: true, result: { ok: true, value: true } };
    }
    if (plan.scenario === "not-found" || plan.scenario === "empty-success") {
      return { captured: true, result: { ok: true, value: false } };
    }
    return { captured: true, result: { ok: false } };
  },
  driver: (plan, observe) =>
    Effect.gen(function* runOnNpm() {
      const captured = yield* Ref.make(true);
      const spawner = recordingSpawner(captured, NPM_RESPONSES[plan.scenario]);
      const exit = yield* onNpm({
        directory: "libs/kit",
        name: "@r_masseater/kit",
        version: "1.2.3",
      }).pipe(Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner), Effect.exit);
      const wasCaptured = yield* Ref.get(captured);
      observe("captured", wasCaptured);
      observe("result", summarizeExit(exit));
    }).pipe(Effect.runPromise),
  check: (_plan, observations, expected) =>
    combineVerdicts([
      checkField({
        observations,
        checkpoint: "captured",
        law: "onNpm never inherits stdout or stderr",
        expected: expected.captured,
      }),
      checkField({
        observations,
        checkpoint: "result",
        law: "onNpm distinguishes exists, E404, and non-404 failures",
        expected: expected.result,
      }),
    ]),
});

oracleProperty({
  id: "msch.publish-workspace.tagged-existence",
  owns: ["src/publish-workspace/tags.ts#tagged"],
  law: {
    statement:
      "tagged captures gh api stdout and stderr without inherit, returns true on exit 0, returns false only when GitHub API returns structured status 404, and fails immediately on 401/403/429/5xx or network/malformed failures.",
    authority: AUTHORITY,
    limits:
      "Evaluated with an in-memory ChildProcessSpawner across 200, 404, and non-404 outcomes.",
  },
  histories: {
    arbitrary: githubPlanArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan: GitHubPlan) => {
    if (plan.scenario === "exists") {
      return { captured: true, result: { ok: true, value: true } };
    }
    if (plan.scenario === "not-found") {
      return { captured: true, result: { ok: true, value: false } };
    }
    return { captured: true, result: { ok: false } };
  },
  driver: (plan, observe) =>
    Effect.gen(function* runTagged() {
      const captured = yield* Ref.make(true);
      const spawner = recordingSpawner(captured, GITHUB_RESPONSES[plan.scenario]);
      const exit = yield* tagged("msch-v1.0.0").pipe(
        Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
        Effect.provideService(ConfigProvider.ConfigProvider, repoConfig),
        Effect.exit,
      );
      const wasCaptured = yield* Ref.get(captured);
      observe("captured", wasCaptured);
      observe("result", summarizeExit(exit));
    }).pipe(Effect.runPromise),
  check: (_plan, observations, expected) =>
    combineVerdicts([
      checkField({
        observations,
        checkpoint: "captured",
        law: "tagged never inherits stdout or stderr",
        expected: expected.captured,
      }),
      checkField({
        observations,
        checkpoint: "result",
        law: "tagged distinguishes exists, 404, and non-404 failures",
        expected: expected.result,
      }),
    ]),
});

oracleProperty({
  id: "msch.publish-workspace.released-existence",
  owns: [
    "src/publish-workspace/plan.ts#released",
    "src/publish-workspace/plan.ts#releasedWithAssets",
  ],
  law: {
    statement:
      "released and releasedWithAssets capture gh api stdout and stderr without inherit, treat only structured HTTP 404 as false, distinguish releases with and without assets, and fail immediately on 401/403/429/5xx or network failures.",
    authority: AUTHORITY,
    limits:
      "Evaluated with an in-memory ChildProcessSpawner across 200, 404, and non-404 outcomes.",
  },
  histories: {
    arbitrary: releasePlanArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan: ReleasePlan) => {
    if (plan.scenario === "exists-with-assets") {
      return {
        captured: true,
        released: { ok: true, value: true },
        withAssets: { ok: true, value: true },
      };
    }
    if (plan.scenario === "exists-without-assets") {
      return {
        captured: true,
        released: { ok: true, value: true },
        withAssets: { ok: true, value: false },
      };
    }
    if (plan.scenario === "not-found") {
      return {
        captured: true,
        released: { ok: true, value: false },
        withAssets: { ok: true, value: false },
      };
    }
    return {
      captured: true,
      released: { ok: false },
      withAssets: { ok: false },
    };
  },
  driver: (plan, observe) =>
    Effect.gen(function* runReleased() {
      const captured = yield* Ref.make(true);
      const spawner = recordingSpawner(captured, RELEASE_RESPONSES[plan.scenario]);
      const provide = <Value, Failure>(
        effect: Effect.Effect<Value, Failure, ChildProcessSpawner.ChildProcessSpawner>,
      ): Effect.Effect<Exit.Exit<Value, Failure>> =>
        effect.pipe(
          Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
          Effect.provideService(ConfigProvider.ConfigProvider, repoConfig),
          Effect.exit,
        );
      const existsExit = yield* provide(released("msch-v1.0.0"));
      const assetsExit = yield* provide(releasedWithAssets("msch-v1.0.0"));
      const wasCaptured = yield* Ref.get(captured);
      observe("captured", wasCaptured);
      observe("released", summarizeExit(existsExit));
      observe("withAssets", summarizeExit(assetsExit));
    }).pipe(Effect.runPromise),
  check: (_plan, observations, expected) =>
    combineVerdicts([
      checkField({
        observations,
        checkpoint: "captured",
        law: "released and releasedWithAssets never inherit stdout or stderr",
        expected: expected.captured,
      }),
      checkField({
        observations,
        checkpoint: "released",
        law: "released distinguishes exists, 404, and non-404 failures",
        expected: expected.released,
      }),
      checkField({
        observations,
        checkpoint: "withAssets",
        law: "releasedWithAssets distinguishes assets, empty assets, 404, and non-404 failures",
        expected: expected.withAssets,
      }),
    ]),
});

oracleProperty({
  id: "msch.publish-workspace.untagged-versions-existence",
  owns: ["src/publish-workspace/tags.ts#untaggedVersions"],
  law: {
    statement:
      "untaggedVersions returns empty on npm E404, parses single or array npm versions and filters untagged prior releases, and fails immediately on non-404 npm or GitHub errors.",
    authority: AUTHORITY,
    limits: "Evaluated with an in-memory ChildProcessSpawner across npm and GitHub tag outcomes.",
  },
  histories: {
    arbitrary: untaggedPlanArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan: UntaggedPlan) => ({ result: expectedUntagged(plan) }),
  driver: (plan, observe) =>
    Effect.gen(function* runUntagged() {
      const spawner = ChildProcessSpawner.make((command) => {
        const args = argsOf(command);
        if (Option.contains(Arr.head(args), "view")) {
          return Effect.succeed(fakeHandle(UNTAGGED_NPM_RESPONSES[plan.npmScenario]));
        }
        return Effect.succeed(fakeHandle(UNTAGGED_TAG_RESPONSES[plan.tagScenario]));
      });
      const exit = yield* untaggedVersions({
        directory: "libs/kit",
        manifest: { name: "@r_masseater/kit", version: "1.0.0" },
      }).pipe(
        Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
        Effect.provideService(ConfigProvider.ConfigProvider, repoConfig),
        Effect.exit,
      );
      observe("result", summarizeExit(exit));
    }).pipe(Effect.runPromise),
  check: (_plan, observations, expected) =>
    checkField({
      observations,
      checkpoint: "result",
      law: "untaggedVersions E404 and non-404 handling",
      expected: expected.result,
    }),
});

/** @hime5 msch.test.existence.most-hidden */
const MOST_HIDDEN = 60;

/** @hime5 msch.test.existence.visible-tries */
const VISIBLE_CHECKS = 41;

/** @hime5 msch.test.existence.waited */
const WAITED = "20 minutes";

/** @hime5 msch.test.existence.visible-plan-arb */
const visiblePlanArb = record({ hidden: integer({ min: ZERO, max: MOST_HIDDEN }) });

const delayedSpawner = (
  checks: Ref.Ref<number>,
  hidden: number,
): ChildProcessSpawner.ChildProcessSpawner["Service"] =>
  ChildProcessSpawner.make(() =>
    Ref.getAndUpdate(checks, (count) => count + ONE).pipe(
      Effect.map((count) => {
        if (count < hidden) {
          return fakeHandle(NPM_RESPONSES["not-found"]);
        }
        return fakeHandle(NPM_RESPONSES.exists);
      }),
    ),
  );

oracleProperty({
  id: "msch.publish-workspace.until-visible",
  owns: ["src/publish-workspace/npm.ts#untilVisible"],
  law: {
    statement:
      "untilVisible checks npm until the version shows and succeeds then, and fails when npm still does not show it after 41 checks, so a publish run ends only once its version can be read.",
    authority: AUTHORITY,
    limits: "Evaluated with npm hiding the version for up to 60 checks under a test clock.",
  },
  histories: {
    arbitrary: visiblePlanArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => {
    if (plan.hidden < VISIBLE_CHECKS) {
      return { result: { ok: true }, checks: plan.hidden + ONE };
    }
    return { result: { ok: false }, checks: VISIBLE_CHECKS };
  },
  driver: (plan, observe) =>
    Effect.gen(function* runUntilVisible() {
      const checks = yield* Ref.make(ZERO);
      const fiber = yield* untilVisible("libs/kit", {
        name: "@r_masseater/kit",
        version: "1.2.3",
      }).pipe(
        Effect.provideService(
          ChildProcessSpawner.ChildProcessSpawner,
          delayedSpawner(checks, plan.hidden),
        ),
        Effect.exit,
        Effect.forkChild,
      );
      yield* TestClock.adjust(WAITED);
      const exit = yield* Fiber.join(fiber);
      observe("result", { ok: Exit.isSuccess(exit) });
      const count = yield* Ref.get(checks);
      observe("checks", count);
    }).pipe(Effect.provide(TestClock.layer()), Effect.runPromise),
  check: (_plan, observations, expected) =>
    combineVerdicts([
      checkField({
        observations,
        checkpoint: "result",
        law: "untilVisible succeeds once npm shows the version",
        expected: expected.result,
      }),
      checkField({
        observations,
        checkpoint: "checks",
        law: "untilVisible stops checking once npm shows the version or after 41 checks",
        expected: expected.checks,
      }),
    ]),
});
