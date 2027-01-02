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
  Record as Rec,
  Ref,
  Schema,
  Sink,
  Stream,
  String as Str,
  pipe,
} from "effect";
import { HttpClient, HttpClientError, HttpClientResponse } from "effect/http";
import type { HttpClientRequest } from "effect/http";
import { ChildProcessSpawner } from "effect/process";
import type { ChildProcess } from "effect/process";
import { TestClock } from "effect/testing";
import { constantFrom, integer, record, subarray } from "fast-check";

import { released, uploadedAssets } from "./github-releases.ts";
import { untilVisible } from "./publish-npm/index.ts";
import { onNpm } from "./read-registry/index.ts";
import { olderRevisions, repositoryTags, tagCommit } from "./tags.ts";
import type { Tags } from "./tags.ts";

/** @hime5 msch.test.existence.runs */
const RUNS = 100;

/** @hime5 msch.test.existence.no-status */
const NO_STATUS = 0;

/** @hime5 msch.test.existence.succeeded */
const SUCCEEDED = 0;

/** @hime5 msch.test.existence.nothing */
const NOTHING = 0;

/** @hime5 msch.test.existence.lowest */
const LOWEST = 0;

/** @hime5 msch.test.existence.replay-seed */
const REPLAY_SEED = 1;

/** @hime5 msch.test.existence.failed */
const FAILED = 1;

/** @hime5 msch.test.existence.step */
const STEP = 1;

/** @hime5 msch.test.existence.requested-once */
const REQUESTED_ONCE = 1;

/** @hime5 msch.test.existence.fake-pid */
const FAKE_PID = 42;

/** @hime5 msch.test.existence.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [REPLAY_SEED];

/** @hime5 msch.test.existence.authority */
const AUTHORITY = "libs/msch/AGENTS.md";

/** @hime5 msch.test.existence.repository */
const REPOSITORY = "example/ecosystems";

/** @hime5 msch.test.existence.ok */
const OK = 200;

/** @hime5 msch.test.existence.http-not-found */
const NOT_FOUND = 404;

/** @hime5 msch.test.existence.unavailable */
const UNAVAILABLE = 503;

/** @hime5 msch.test.existence.npm-scenarios */
const NPM_SCENARIOS = [
  "exists",
  "not-found",
  "unauthorized",
  "forbidden",
  "malformed-json",
  "rate-limited",
  "server-error",
  "network-error",
  "recovers",
] as const;

type NpmScenario = (typeof NPM_SCENARIOS)[number];

/** @hime5 msch.test.existence.npm-statuses */
const NPM_STATUSES: Readonly<Record<NpmScenario, number>> = {
  exists: OK,
  "not-found": NOT_FOUND,
  unauthorized: 401,
  forbidden: 403,
  "malformed-json": OK,
  "rate-limited": 429,
  "server-error": UNAVAILABLE,
  "network-error": NO_STATUS,
  recovers: OK,
};

/** @hime5 msch.test.existence.passing-failures */
const PASSING_FAILURES: readonly NpmScenario[] = ["rate-limited", "server-error", "network-error"];

/** @hime5 msch.test.existence.requests-before-giving-up */
const REQUESTS_BEFORE_GIVING_UP = 4;

/** @hime5 msch.test.existence.requests-to-recover */
const REQUESTS_TO_RECOVER = 3;

/** @hime5 msch.test.existence.patience */
const PATIENCE = "1 minute";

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
  "exists-with-broken-upload",
  "exists-without-assets",
  "not-found",
  "unauthorized",
  "forbidden",
  "rate-limited",
  "server-error",
  "network-error",
] as const;

type ReleaseScenario = (typeof RELEASE_SCENARIOS)[number];

/** @hime5 msch.test.existence.registry-scenarios */
const REGISTRY_SCENARIOS = ["published", "not-found", "forbidden"] as const;

type RegistryScenario = (typeof REGISTRY_SCENARIOS)[number];

/** @hime5 msch.test.existence.version-states */
const VERSION_STATES = [
  "absent",
  "tagged",
  "untagged",
  "provenance-late",
  "built-elsewhere",
  "unattested",
] as const;

type VersionState = (typeof VERSION_STATES)[number];

/** @hime5 msch.test.existence.current-version */
const CURRENT = "1.0.0";

/** @hime5 msch.test.existence.older-releases */
const OLDER_RELEASES = ["0.8.0", "0.9.0", "1.1.0"] as const;

/** @hime5 msch.test.existence.passed-over-versions */
const PASSED_OVER = ["0.0.0", "1.0.0-beta.1", CURRENT] as const;

/** @hime5 msch.test.existence.published */
type Published = (typeof OLDER_RELEASES)[number] | (typeof PASSED_OVER)[number];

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
  readonly names: readonly string[];
}

/** @hime5 msch.test.existence.target-plan */
interface TargetPlan {
  readonly tag: "lightweight" | "annotated" | "missing";
}

/** @hime5 msch.test.existence.release-plan */
interface ReleasePlan {
  readonly scenario: ReleaseScenario;
}

/** @hime5 msch.test.existence.older-plan */
interface OlderPlan {
  readonly registry: RegistryScenario;
  readonly versions: Readonly<Record<Published, VersionState>>;
}

/** @hime5 msch.test.existence.package */
const PACKAGE = "@r_masseater/kit";

/** @hime5 msch.test.existence.elsewhere */
const ELSEWHERE = "example/before-the-split";

/** @hime5 msch.test.existence.slsa */
const SLSA = "https://slsa.dev/provenance/v1";

/** @hime5 msch.test.existence.attestations */
const ATTESTATIONS = "https://registry.npmjs.org/-/npm/v1/attestations/";

/** @hime5 msch.test.existence.encoder */
const ENCODER = new TextEncoder();

/** @hime5 msch.test.existence.json */
const Json = Schema.fromJsonString(Schema.Unknown);

const encodeJson = (value: unknown): string =>
  Option.getOrElse(Schema.encodeOption(Json)(value), () => "");

/** @hime5 msch.test.existence.github-responses */
const GITHUB_RESPONSES: Readonly<Record<GitHubScenario, FakeProcess>> = {
  exists: { code: SUCCEEDED, stdout: "[]", stderr: "" },
  "not-found": {
    code: FAILED,
    stdout: '{"message":"Not Found","status":"404"}',
    stderr: "gh: Not Found (HTTP 404)\n",
  },
  unauthorized: {
    code: FAILED,
    stdout: '{"message":"Bad credentials","status":"401"}',
    stderr: "gh: Bad credentials (HTTP 401)\n",
  },
  forbidden: {
    code: FAILED,
    stdout: '{"message":"API rate limit exceeded","status":"403"}',
    stderr: "gh: Forbidden (HTTP 403)\n",
  },
  "rate-limited": {
    code: FAILED,
    stdout: '{"message":"Too Many Requests","status":"429"}',
    stderr: "gh: Too Many Requests (HTTP 429)\n",
  },
  "server-error": {
    code: FAILED,
    stdout: '{"message":"Bad Gateway","status":"502"}',
    stderr: "gh: Bad Gateway (HTTP 502)\n",
  },
  "network-error": {
    code: FAILED,
    stdout: "",
    stderr: "dial tcp: lookup api.github.com: no such host\n",
  },
  "html-gateway": { code: FAILED, stdout: "<html>503 Service Unavailable</html>", stderr: "" },
};

/** @hime5 msch.test.existence.release-responses */
const RELEASE_RESPONSES: Readonly<Record<ReleaseScenario, FakeProcess>> = {
  "exists-with-assets": {
    code: SUCCEEDED,
    stdout:
      '{"id":1,"assets":[{"name":"linux","state":"uploaded"},{"name":"macos","state":"uploaded"}]}',
    stderr: "",
  },
  "exists-with-broken-upload": {
    code: SUCCEEDED,
    stdout:
      '{"id":1,"assets":[{"name":"linux","state":"uploaded"},{"name":"macos","state":"starter"}]}',
    stderr: "",
  },
  "exists-without-assets": { code: SUCCEEDED, stdout: '{"id":1,"assets":[]}', stderr: "" },
  "not-found": {
    code: FAILED,
    stdout: '{"message":"Not Found","status":"404"}',
    stderr: "gh: Not Found (HTTP 404)\n",
  },
  unauthorized: {
    code: FAILED,
    stdout: '{"message":"Bad credentials","status":"401"}',
    stderr: "gh: Bad credentials (HTTP 401)\n",
  },
  forbidden: {
    code: FAILED,
    stdout: '{"message":"Forbidden","status":"403"}',
    stderr: "gh: Forbidden (HTTP 403)\n",
  },
  "rate-limited": {
    code: FAILED,
    stdout: '{"message":"Too Many Requests","status":"429"}',
    stderr: "gh: Too Many Requests (HTTP 429)\n",
  },
  "server-error": {
    code: FAILED,
    stdout: '{"message":"Internal Server Error","status":"500"}',
    stderr: "gh: Internal Server Error (HTTP 500)\n",
  },
  "network-error": { code: FAILED, stdout: "", stderr: "dial tcp: connection reset by peer\n" },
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

const manifestResponse = (): Response => Response.json({ dist: {} });

const npmResponse = (scenario: NpmScenario, earlier: number): Response => {
  if (scenario === "recovers" && earlier + STEP < REQUESTS_TO_RECOVER) {
    return new Response("", { status: UNAVAILABLE });
  }
  if (scenario === "exists" || scenario === "recovers") {
    return manifestResponse();
  }
  return new Response("<html></html>", { status: NPM_STATUSES[scenario] });
};

const npmAnswering = (requests: Ref.Ref<number>, scenario: NpmScenario): HttpClient.HttpClient =>
  HttpClient.make((request: HttpClientRequest.HttpClientRequest) =>
    Ref.getAndUpdate(requests, (count) => count + STEP).pipe(
      Effect.flatMap((earlier) => {
        if (scenario === "network-error") {
          const reason = new HttpClientError.TransportError({ request });
          return Effect.fail(new HttpClientError.HttpClientError({ reason }));
        }
        return Effect.succeed(HttpClientResponse.fromWeb(request, npmResponse(scenario, earlier)));
      }),
    ),
  );

const expectedRequests = (scenario: NpmScenario): number => {
  if (Arr.contains(PASSING_FAILURES, scenario)) {
    return REQUESTS_BEFORE_GIVING_UP;
  }
  if (scenario === "recovers") {
    return REQUESTS_TO_RECOVER;
  }
  return REQUESTED_ONCE;
};

const expectedOnNpm = (scenario: NpmScenario): Readonly<{ ok: boolean; value?: boolean }> => {
  if (scenario === "exists" || scenario === "recovers") {
    return { ok: true, value: true };
  }
  if (scenario === "not-found") {
    return { ok: true, value: false };
  }
  return { ok: false };
};

const refOf = (name: string): Readonly<Record<string, unknown>> => ({
  ref: `refs/tags/${name}`,
  object: { type: "commit", sha: `sha-of-${name}` },
});

const tagsAnswer = (plan: GitHubPlan): FakeProcess => {
  if (plan.scenario !== "exists") {
    return GITHUB_RESPONSES[plan.scenario];
  }
  const refs = pipe(plan.names, Arr.map(refOf));
  return { code: SUCCEEDED, stdout: encodeJson(refs), stderr: "" };
};

const shaOf = (version: string): string => `built-${version}`;

const statementOf = (repository: string, version: string): string => {
  const uri = `git+https://github.com/${repository}@refs/heads/main`;
  const resolvedDependencies = [{ uri, digest: { gitCommit: shaOf(version) } }];
  return btoa(encodeJson({ predicate: { buildDefinition: { resolvedDependencies } } }));
};

const publishedManifestOf = (state: VersionState): unknown => {
  if (state === "unattested") {
    return { repository: { url: `git+https://github.com/${REPOSITORY}.git` }, dist: {} };
  }
  const dist = { attestations: { provenance: { predicateType: SLSA } } };
  if (state === "built-elsewhere") {
    return { repository: { url: `git+https://github.com/${ELSEWHERE}.git` }, dist };
  }
  return { repository: { url: `git+https://github.com/${REPOSITORY}.git` }, dist };
};

const packumentOf = ({ registry, versions }: OlderPlan): Response => {
  if (registry === "not-found") {
    return new Response("", { status: NOT_FOUND });
  }
  if (registry === "forbidden") {
    return new Response("", { status: NPM_STATUSES.forbidden });
  }
  const published = pipe(
    versions,
    Rec.filter((state) => state !== "absent"),
    Rec.map(publishedManifestOf),
  );
  return Response.json({ versions: published });
};

const attestationOf = ({ versions }: OlderPlan, version: string): Response => {
  const state = pipe(
    Rec.toEntries(versions),
    Arr.findFirst(([known]) => known === version),
  );
  if (Option.exists(state, ([, found]) => found === "untagged")) {
    const bundle = { dsseEnvelope: { payload: statementOf(REPOSITORY, version) } };
    return Response.json({ attestations: [{ predicateType: SLSA, bundle }] });
  }
  return new Response("", { status: NOT_FOUND });
};

const registryAnswering = (plan: OlderPlan): HttpClient.HttpClient =>
  HttpClient.make((request: HttpClientRequest.HttpClientRequest) => {
    const url = decodeURIComponent(request.url);
    if (Str.startsWith(ATTESTATIONS)(url)) {
      const version = Str.slice(ATTESTATIONS.length + `${PACKAGE}@`.length)(url);
      return Effect.succeed(HttpClientResponse.fromWeb(request, attestationOf(plan, version)));
    }
    return Effect.succeed(HttpClientResponse.fromWeb(request, packumentOf(plan)));
  });

const knownTags = ({ versions }: OlderPlan): Tags =>
  new Map(
    pipe(
      Rec.toEntries(versions),
      Arr.filter(([, state]) => state === "tagged"),
      Arr.map(([version]) => [`kit-v${version}`, { type: "commit", sha: shaOf(version) }] as const),
    ),
  );

const expectedOlder = (plan: OlderPlan): Readonly<{ ok: boolean; value?: readonly unknown[] }> => {
  if (plan.registry === "not-found") {
    return { ok: true, value: [] };
  }
  if (plan.registry === "forbidden") {
    return { ok: false };
  }
  return {
    ok: true,
    value: pipe(
      OLDER_RELEASES,
      Arr.filter((version) => plan.versions[version] === "untagged"),
      Arr.map((version) => ({ tag: `kit-v${version}`, sha: shaOf(version) })),
    ),
  };
};

/** @hime5 msch.test.existence.npm-plan-arb */
const npmPlanArb = record({ scenario: constantFrom(...NPM_SCENARIOS) });

/** @hime5 msch.test.existence.github-plan-arb */
const githubPlanArb = record({
  scenario: constantFrom(...GITHUB_SCENARIOS),
  names: subarray(["msch-v1.0.0", "kit-v0.9.0", "release/2"]),
});

/** @hime5 msch.test.existence.target-plan-arb */
const targetPlanArb = record({
  tag: constantFrom<TargetPlan["tag"]>("lightweight", "annotated", "missing"),
});

/** @hime5 msch.test.existence.release-plan-arb */
const releasePlanArb = record({ scenario: constantFrom(...RELEASE_SCENARIOS) });

/** @hime5 msch.test.existence.version-state-arb */
const versionStateArb = constantFrom(...VERSION_STATES);

/** @hime5 msch.test.existence.older-plan-arb */
const olderPlanArb = record({
  registry: constantFrom<RegistryScenario>(...REGISTRY_SCENARIOS, "published", "published"),
  versions: record({
    "0.0.0": versionStateArb,
    "0.8.0": versionStateArb,
    "0.9.0": versionStateArb,
    "1.0.0-beta.1": versionStateArb,
    "1.0.0": versionStateArb,
    "1.1.0": versionStateArb,
  }),
});

/** @hime5 msch.test.existence.repo-config */
const repoConfig = ConfigProvider.fromEnvRecord({ GITHUB_REPOSITORY: REPOSITORY });

oracleProperty({
  id: "msch.publish-workspace.on-npm-existence",
  owns: ["src/publish-workspace/read-registry/npm-lookup.ts#onNpm"],
  law: {
    statement:
      "onNpm asks the registry for the one version, answers true when it returns the manifest and false only when it answers 404, asks again up to three times when the answer may pass (429, 5xx or no connection), and fails on every other answer, so a version is neither taken for missing nor published twice because npm could not be read.",
    authority: AUTHORITY,
    limits: "Evaluated with an in-memory HttpClient under a test clock.",
  },
  histories: {
    arbitrary: npmPlanArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: ({ scenario }: NpmPlan) => ({
    result: expectedOnNpm(scenario),
    requests: expectedRequests(scenario),
  }),
  driver: ({ scenario }, observe) =>
    Effect.gen(function* runOnNpm() {
      const requests = yield* Ref.make(NOTHING);
      const fiber = yield* onNpm({ name: PACKAGE, version: "1.2.3" }).pipe(
        Effect.provideService(HttpClient.HttpClient, npmAnswering(requests, scenario)),
        Effect.exit,
        Effect.forkChild,
      );
      yield* TestClock.adjust(PATIENCE);
      const exit = yield* Fiber.join(fiber);
      observe("result", summarizeExit(exit));
      const count = yield* Ref.get(requests);
      observe("requests", count);
    }).pipe(Effect.provide(TestClock.layer()), Effect.runPromise),
  check: (_plan, observations, expected) =>
    combineVerdicts([
      checkField({
        observations,
        checkpoint: "result",
        law: "onNpm distinguishes exists, 404, and other failures",
        expected: expected.result,
      }),
      checkField({
        observations,
        checkpoint: "requests",
        law: "onNpm asks again only when the answer may pass",
        expected: expected.requests,
      }),
    ]),
});

oracleProperty({
  id: "msch.publish-workspace.repository-tags",
  owns: ["src/publish-workspace/tags.ts#repositoryTags"],
  law: {
    statement:
      "repositoryTags reads every tag of the repository with its commit in one lookup, captures gh api stdout and stderr without inherit, and fails on every answer that is not a list of tags, so a tag is never taken for missing because GitHub could not be read.",
    authority: AUTHORITY,
    limits:
      "Evaluated with an in-memory ChildProcessSpawner on up to three tags and on 404 and other failures.",
  },
  histories: {
    arbitrary: githubPlanArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan: GitHubPlan) => {
    if (plan.scenario !== "exists") {
      return { captured: true, result: { ok: false } };
    }
    const tags = pipe(
      plan.names,
      Arr.map((name) => [name, `sha-of-${name}`]),
    );
    return { captured: true, result: { ok: true, value: tags } };
  },
  driver: (plan, observe) =>
    Effect.gen(function* runRepositoryTags() {
      const captured = yield* Ref.make(true);
      const spawner = recordingSpawner(captured, tagsAnswer(plan));
      const exit = yield* repositoryTags().pipe(
        Effect.map((tags) =>
          pipe(
            [...tags],
            Arr.map(([name, { sha }]) => [name, sha]),
          ),
        ),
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
        law: "repositoryTags never inherits stdout or stderr",
        expected: expected.captured,
      }),
      checkField({
        observations,
        checkpoint: "result",
        law: "repositoryTags lists the tags and fails on every other answer",
        expected: expected.result,
      }),
    ]),
});

/** @hime5 msch.test.existence.tag-targets */
const TAG_TARGETS: Tags = new Map([
  ["lightweight", { type: "commit", sha: "the-commit" }],
  ["annotated", { type: "tag", sha: "the-tag-object" }],
]);

/** @hime5 msch.test.existence.target-commits */
const TARGET_COMMITS: Readonly<Record<TargetPlan["tag"], string>> = {
  lightweight: "the-commit",
  annotated: "commit-behind-the-tag",
  missing: "none",
};

oracleProperty({
  id: "msch.publish-workspace.tag-commit",
  owns: ["src/publish-workspace/tags.ts#tagCommit"],
  law: {
    statement:
      "tagCommit gives the commit that a tag names, also through the object of an annotated tag, and none for a tag that the repository lacks.",
    authority: AUTHORITY,
    limits: "Evaluated on a lightweight, an annotated and a missing tag.",
  },
  histories: {
    arbitrary: targetPlanArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: ({ tag }: TargetPlan) => ({ commit: TARGET_COMMITS[tag] }),
  driver: ({ tag }, observe) =>
    Effect.gen(function* runTagCommit() {
      const captured = yield* Ref.make(true);
      const answer = { code: SUCCEEDED, stdout: `${TARGET_COMMITS.annotated}\n`, stderr: "" };
      const commit = yield* tagCommit(TAG_TARGETS, tag).pipe(
        Effect.provideService(
          ChildProcessSpawner.ChildProcessSpawner,
          recordingSpawner(captured, answer),
        ),
        Effect.provideService(ConfigProvider.ConfigProvider, repoConfig),
      );
      observe(
        "commit",
        Option.getOrElse(commit, () => "none"),
      );
    }).pipe(Effect.runPromise),
  check: (_plan, observations, expected) =>
    checkField({
      observations,
      checkpoint: "commit",
      law: "tagCommit reads the commit behind a tag",
      expected: expected.commit,
    }),
});

oracleProperty({
  id: "msch.publish-workspace.released-existence",
  owns: [
    "src/publish-workspace/github-releases.ts#released",
    "src/publish-workspace/github-releases.ts#uploadedAssets",
  ],
  law: {
    statement:
      "released and uploadedAssets capture gh api stdout and stderr without inherit, treat only structured HTTP 404 as a missing release, and fail immediately on 401/403/429/5xx or network failures; uploadedAssets names the assets whose upload has ended and leaves out the empty ones that GitHub keeps after a failed upload.",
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
        assets: { ok: true, value: ["linux", "macos"] },
      };
    }
    if (plan.scenario === "exists-with-broken-upload") {
      return {
        captured: true,
        released: { ok: true, value: true },
        assets: { ok: true, value: ["linux"] },
      };
    }
    if (plan.scenario === "exists-without-assets") {
      return {
        captured: true,
        released: { ok: true, value: true },
        assets: { ok: true, value: [] },
      };
    }
    if (plan.scenario === "not-found") {
      return {
        captured: true,
        released: { ok: true, value: false },
        assets: { ok: true, value: [] },
      };
    }
    return {
      captured: true,
      released: { ok: false },
      assets: { ok: false },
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
      const assetsExit = yield* provide(uploadedAssets("msch-v1.0.0"));
      const wasCaptured = yield* Ref.get(captured);
      observe("captured", wasCaptured);
      observe("released", summarizeExit(existsExit));
      observe("assets", summarizeExit(assetsExit));
    }).pipe(Effect.runPromise),
  check: (_plan, observations, expected) =>
    combineVerdicts([
      checkField({
        observations,
        checkpoint: "captured",
        law: "released and uploadedAssets never inherit stdout or stderr",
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
        checkpoint: "assets",
        law: "uploadedAssets names the uploaded assets and distinguishes 404 and non-404 failures",
        expected: expected.assets,
      }),
    ]),
});

oracleProperty({
  id: "msch.publish-workspace.older-revisions",
  owns: ["src/publish-workspace/tags.ts#olderRevisions"],
  law: {
    statement:
      "olderRevisions names, for every other release of the package on npm that this repository built and that has no tag, the tag and the commit in its provenance; it leaves out the version of the manifest, prereleases, the placeholder 0.0.0, versions built elsewhere or without provenance, and versions whose commit npm does not name yet.",
    authority: AUTHORITY,
    limits:
      "Evaluated with an in-memory HttpClient on six versions in every state of tag and provenance, a package npm does not know, and an unreadable registry.",
  },
  histories: {
    arbitrary: olderPlanArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan: OlderPlan) => ({ result: expectedOlder(plan) }),
  driver: (plan, observe) =>
    Effect.gen(function* runOlderRevisions() {
      const exit = yield* olderRevisions(knownTags(plan), {
        directory: "libs/kit",
        manifest: { name: PACKAGE, version: CURRENT },
      }).pipe(
        Effect.provideService(HttpClient.HttpClient, registryAnswering(plan)),
        Effect.provideService(ConfigProvider.ConfigProvider, repoConfig),
        Effect.provideService(
          ChildProcessSpawner.ChildProcessSpawner,
          ChildProcessSpawner.make(() => Effect.succeed(fakeHandle(GITHUB_RESPONSES.forbidden))),
        ),
        Effect.exit,
      );
      observe("result", summarizeExit(exit));
    }).pipe(Effect.runPromise),
  check: (_plan, observations, expected) =>
    checkField({
      observations,
      checkpoint: "result",
      law: "olderRevisions names the untagged releases this repository built",
      expected: expected.result,
    }),
});

/** @hime5 msch.test.existence.most-hidden */
const MOST_HIDDEN = 400;

/** @hime5 msch.test.existence.visible-tries */
const VISIBLE_CHECKS = 361;

/** @hime5 msch.test.existence.waited */
const WAITED = "31 minutes";

/** @hime5 msch.test.existence.visible-plan-arb */
const visiblePlanArb = record({ hidden: integer({ min: LOWEST, max: MOST_HIDDEN }) });

const hidingRegistry = (checks: Ref.Ref<number>, hidden: number): HttpClient.HttpClient =>
  HttpClient.make((request: HttpClientRequest.HttpClientRequest) =>
    Ref.getAndUpdate(checks, (count) => count + STEP).pipe(
      Effect.map((count) => {
        if (count < hidden) {
          return new Response("", { status: NOT_FOUND });
        }
        return manifestResponse();
      }),
      Effect.map((response) => HttpClientResponse.fromWeb(request, response)),
    ),
  );

oracleProperty({
  id: "msch.publish-workspace.until-visible",
  owns: ["src/publish-workspace/publish-npm/npm.ts#untilVisible"],
  law: {
    statement:
      "untilVisible asks npm for the version every 5 seconds until it shows and succeeds then, and fails when npm still does not show it after 30 minutes, so a publish run ends only once its version can be read.",
    authority: AUTHORITY,
    limits: "Evaluated with npm hiding the version for up to 400 checks under a test clock.",
  },
  histories: {
    arbitrary: visiblePlanArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => {
    if (plan.hidden < VISIBLE_CHECKS) {
      return { result: { ok: true }, checks: plan.hidden + STEP };
    }
    return { result: { ok: false }, checks: VISIBLE_CHECKS };
  },
  driver: (plan, observe) =>
    Effect.gen(function* runUntilVisible() {
      const checks = yield* Ref.make(NOTHING);
      const fiber = yield* untilVisible({ name: PACKAGE, version: "1.2.3" }).pipe(
        Effect.provideService(HttpClient.HttpClient, hidingRegistry(checks, plan.hidden)),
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
        law: "untilVisible stops checking once npm shows the version or after 30 minutes",
        expected: expected.checks,
      }),
    ]),
});
