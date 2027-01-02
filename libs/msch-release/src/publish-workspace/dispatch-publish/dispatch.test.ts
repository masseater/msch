import { RUN_NAME_PREFIX } from "@r_masseater/msch-vocabulary";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import {
  Array as Arr,
  ConfigProvider,
  Effect,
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
import { ChildProcessSpawner } from "effect/process";
import type { ChildProcess } from "effect/process";
import { array, boolean, constantFrom, record } from "fast-check";

import { onlyUnacquired, startFirstWave, unpublishedRunOf } from "./dispatch.ts";
import { heldBack, stepsOf } from "./due.ts";
import type { Due } from "./due.ts";

/** @hime5 msch.test.dispatch.runs */
const RUNS = 100;

/** @hime5 msch.test.dispatch.no-runner */
const NO_RUNNER = 0;

/** @hime5 msch.test.dispatch.lowest */
const LOWEST = 0;

/** @hime5 msch.test.dispatch.success */
const SUCCESS = 0;

/** @hime5 msch.test.dispatch.replay-seed */
const REPLAY_SEED = 1;

/** @hime5 msch.test.dispatch.step */
const STEP = 1;

/** @hime5 msch.test.dispatch.initial-attempt */
const INITIAL_ATTEMPT = 1;

/** @hime5 msch.test.dispatch.runner-id */
const RUNNER = 7;

/** @hime5 msch.test.dispatch.fake-pid */
const FAKE_PID = 99;

/** @hime5 msch.test.dispatch.max-jobs */
const MAX_JOBS = 6;

/** @hime5 msch.test.dispatch.earlier-run */
const EARLIER_RUN = 900;

/** @hime5 msch.test.dispatch.last-attempt */
const LAST_ATTEMPT = 20;

/** @hime5 msch.test.dispatch.released-workspace */
const RELEASED = "@r_masseater/node-repo";

/** @hime5 msch.test.dispatch.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [REPLAY_SEED];

/** @hime5 msch.test.dispatch.authority */
const AUTHORITY = "libs/msch/AGENTS.md";

/** @hime5 msch.test.dispatch.repository */
const REPOSITORY = "example/ecosystems";

/** @hime5 msch.test.dispatch.workspace-prefix */
const WORKSPACE_INPUT_PREFIX = "inputs[workspace]=";

/** @hime5 msch.test.dispatch.rerun-path */
const RERUN_PATH = `repos/${REPOSITORY}/actions/runs/${String(EARLIER_RUN)}/rerun-failed-jobs`;

/** @hime5 msch.test.dispatch.jobs-path */
const JOBS_PATH = `repos/${REPOSITORY}/actions/runs/${String(EARLIER_RUN)}/jobs?per_page=100`;

/** @hime5 msch.test.dispatch.runs-path */
const RUNS_PATH = `repos/${REPOSITORY}/actions/workflows/publish.yml/runs?per_page=100`;

/** @hime5 msch.test.dispatch.commit-path */
const COMMIT_PATH = `repos/${REPOSITORY}/commits/main`;

/** @hime5 msch.test.dispatch.head */
const HEAD = "head";

/** @hime5 msch.test.dispatch.dispatch-path */
const DISPATCH_PATH = `repos/${REPOSITORY}/actions/workflows/publish.yml/dispatches`;

/** @hime5 msch.test.dispatch.workspace-order */
const WORKSPACE_ORDER = ["libs/msch", "libs/fu4", "libs/wism"] as const;

/** @hime5 msch.test.dispatch.conclusion */
type Conclusion = "success" | "failure" | "cancelled" | "skipped";

/** @hime5 msch.test.dispatch.wism-before */
type WismBefore = "none" | "running" | "failed" | "no-runner" | "no-runner-at-last";

/** @hime5 msch.test.dispatch.job-plan */
interface JobPlan {
  readonly conclusion: Conclusion;
  readonly runner_id: number;
}

/** @hime5 msch.test.dispatch.steps-plan */
interface StepsPlan {
  readonly mschNeedsFu4: boolean;
  readonly mschNeedsWism: boolean;
  readonly fu4NeedsWism: boolean;
  readonly mschNpm: boolean;
  readonly fu4Npm: boolean;
  readonly wismNpm: boolean;
}

/** @hime5 msch.test.dispatch.held-plan */
interface HeldPlan extends StepsPlan {
  readonly mschUsesReleased: boolean;
  readonly fu4UsesReleased: boolean;
  readonly wismUsesReleased: boolean;
  readonly releasedChanged: boolean;
  readonly wismChanged: boolean;
}

/** @hime5 msch.test.dispatch.waves-plan */
interface WavesPlan {
  readonly emptyDue: boolean;
  readonly mschNeedsFu4: boolean;
  readonly mschNeedsWism: boolean;
  readonly fu4NeedsWism: boolean;
  readonly wismBefore: WismBefore;
}

/** @hime5 msch.test.dispatch.field-check */
interface FieldCheck {
  readonly observations: readonly Observation[];
  readonly checkpoint: string;
  readonly law: string;
  readonly expected: unknown;
}

/** @hime5 msch.test.dispatch.sim-state */
interface SimState {
  readonly dispatched: readonly string[];
  readonly reruns: readonly string[];
  readonly others: readonly string[];
}

/** @hime5 msch.test.dispatch.encoder */
const ENCODER = new TextEncoder();

/** @hime5 msch.test.dispatch.json-codec */
const JsonString = Schema.fromJsonString(Schema.Unknown);

const encodeJson = (value: unknown): Effect.Effect<string> =>
  Schema.encodeEffect(JsonString)(value).pipe(Effect.orDie);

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

/** @hime5 msch.test.dispatch.steps-plan-arb */
const stepsPlanArb = record({
  mschNeedsFu4: boolean(),
  mschNeedsWism: boolean(),
  fu4NeedsWism: boolean(),
  mschNpm: boolean(),
  fu4Npm: boolean(),
  wismNpm: boolean(),
});

/** @hime5 msch.test.dispatch.held-plan-arb */
const heldPlanArb = record({
  mschNeedsFu4: boolean(),
  mschNeedsWism: boolean(),
  fu4NeedsWism: boolean(),
  mschNpm: boolean(),
  fu4Npm: boolean(),
  wismNpm: boolean(),
  mschUsesReleased: boolean(),
  fu4UsesReleased: boolean(),
  wismUsesReleased: boolean(),
  releasedChanged: boolean(),
  wismChanged: boolean(),
});

/** @hime5 msch.test.dispatch.job-arb */
const jobArb = record({
  conclusion: constantFrom<Conclusion>("success", "failure", "cancelled", "skipped"),
  runner_id: constantFrom(NO_RUNNER, RUNNER),
});

/** @hime5 msch.test.dispatch.run-plan-arb */
const runPlanArb = record({
  conclusion: constantFrom<Conclusion>("failure", "cancelled", "success"),
  jobs: array(jobArb, { minLength: LOWEST, maxLength: MAX_JOBS }),
});

/** @hime5 msch.test.dispatch.waves-plan-arb */
const wavesPlanArb = record({
  emptyDue: boolean(),
  mschNeedsFu4: boolean(),
  mschNeedsWism: boolean(),
  fu4NeedsWism: boolean(),
  wismBefore: constantFrom<WismBefore>(
    "none",
    "running",
    "failed",
    "no-runner",
    "no-runner-at-last",
  ),
});

const isUnacquiredJob = (job: JobPlan): boolean =>
  job.conclusion === "cancelled" && job.runner_id === NO_RUNNER;

const depsForMsch = (
  plan: Pick<StepsPlan, "mschNeedsFu4" | "mschNeedsWism">,
): Readonly<Record<string, string>> => {
  const entries: (readonly [string, string])[] = [["effect", "4.2.0"]];
  if (plan.mschNeedsFu4) {
    entries.push(["@r_masseater/fu4", "workspace:*"]);
  }
  if (plan.mschNeedsWism) {
    entries.push(["@r_masseater/wism", "workspace:*"]);
  }
  return Rec.fromEntries(entries);
};

const depsForFu4 = (plan: Pick<StepsPlan, "fu4NeedsWism">): Readonly<Record<string, string>> => {
  if (plan.fu4NeedsWism) {
    return { "@r_masseater/wism": "workspace:*" };
  }
  return {};
};

const withReleased = (
  dependencies: Readonly<Record<string, string>>,
  uses: boolean,
): Readonly<Record<string, string>> => {
  if (uses) {
    return { ...dependencies, [RELEASED]: "workspace:*" };
  }
  return dependencies;
};

const changedFor = (plan: HeldPlan): readonly string[] => {
  const changed: string[] = [];
  if (plan.releasedChanged) {
    changed.push(RELEASED);
  }
  if (plan.wismChanged) {
    changed.push("@r_masseater/wism");
  }
  return changed;
};

const heldDueFor = (plan: HeldPlan): readonly Due[] => [
  {
    directory: "libs/msch",
    manifest: {
      name: "@r_masseater/msch",
      version: "1.0.0",
      dependencies: withReleased(depsForMsch(plan), plan.mschUsesReleased),
    },
    npm: plan.mschNpm,
  },
  {
    directory: "libs/fu4",
    manifest: {
      name: "@r_masseater/fu4",
      version: "1.0.0",
      dependencies: withReleased(depsForFu4(plan), plan.fu4UsesReleased),
    },
    npm: plan.fu4Npm,
  },
  {
    directory: "libs/wism",
    manifest: {
      name: "@r_masseater/wism",
      version: "1.0.0",
      dependencies: withReleased({}, plan.wismUsesReleased),
    },
    npm: plan.wismNpm,
  },
];

const heldDirectories = (plan: HeldPlan): readonly string[] => {
  const wismStale = plan.wismChanged || (plan.wismUsesReleased && plan.releasedChanged);
  const wism = plan.wismNpm && wismStale;
  const usesStaleWism = wism || plan.wismChanged;
  const fu4 =
    plan.fu4Npm &&
    ((plan.fu4UsesReleased && plan.releasedChanged) || (plan.fu4NeedsWism && usesStaleWism));
  const msch =
    plan.mschNpm &&
    ((plan.mschUsesReleased && plan.releasedChanged) ||
      (plan.mschNeedsFu4 && fu4) ||
      (plan.mschNeedsWism && usesStaleWism));
  const held = pipe(
    [
      { directory: "libs/msch", held: msch },
      { directory: "libs/fu4", held: fu4 },
      { directory: "libs/wism", held: wism },
    ],
    Arr.filter((entry) => entry.held),
    Arr.map(({ directory }) => directory),
  );
  return Arr.sort(held, Str.Order);
};

const dueWorkspacesFor = (plan: WavesPlan): readonly Due[] => {
  if (plan.emptyDue) {
    return [];
  }
  return [
    {
      directory: "libs/msch",
      manifest: { name: "@r_masseater/msch", version: "1.0.0", dependencies: depsForMsch(plan) },
      npm: true,
    },
    {
      directory: "libs/fu4",
      manifest: { name: "@r_masseater/fu4", version: "1.0.0", dependencies: depsForFu4(plan) },
      npm: true,
    },
    {
      directory: "libs/wism",
      manifest: { name: "@r_masseater/wism", version: "1.0.0", dependencies: {} },
      npm: true,
    },
  ];
};

const firstWaveOf = (plan: WavesPlan): readonly string[] => {
  if (plan.emptyDue) {
    return [];
  }
  const waits: Readonly<Record<(typeof WORKSPACE_ORDER)[number], boolean>> = {
    "libs/msch": plan.mschNeedsFu4 || plan.mschNeedsWism,
    "libs/fu4": plan.fu4NeedsWism,
    "libs/wism": false,
  };
  return pipe(
    WORKSPACE_ORDER,
    Arr.filter((directory) => !waits[directory]),
  );
};

const expectedStart = (plan: WavesPlan): SimState => ({
  dispatched: pipe(
    firstWaveOf(plan),
    Arr.filter((directory) => plan.wismBefore === "none" || directory !== "libs/wism"),
  ),
  reruns: pipe(
    [RERUN_PATH],
    Arr.filter(() => !plan.emptyDue && plan.wismBefore === "no-runner"),
  ),
  others: [],
});

const bytesOf = (text: string): Stream.Stream<Uint8Array> => {
  if (Str.isEmpty(text)) {
    return Stream.empty;
  }
  return Stream.make(ENCODER.encode(text));
};

const okHandle = (stdout: string): ChildProcessSpawner.ChildProcessHandle => {
  const exitCode = ChildProcessSpawner.ExitCode(SUCCESS);
  const reref: ChildProcessSpawner.Reref = Effect.void;
  return ChildProcessSpawner.makeHandle({
    pid: ChildProcessSpawner.ProcessId(FAKE_PID),
    exitCode: Effect.succeed(exitCode),
    exitStatus: Effect.succeed({ _tag: "Exited", code: exitCode }),
    isRunning: Effect.succeed(false),
    kill: () => Effect.void,
    stdin: Sink.drain,
    stdout: bytesOf(stdout),
    stderr: Stream.empty,
    all: bytesOf(stdout),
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

const jsonHandle = (value: unknown): Effect.Effect<ChildProcessSpawner.ChildProcessHandle> =>
  encodeJson(value).pipe(Effect.map(okHandle));

const earlierJobsOf = ({ wismBefore }: WavesPlan): unknown => {
  if (wismBefore === "failed") {
    return { jobs: [{ conclusion: "failure", runner_id: RUNNER }] };
  }
  return {
    jobs: [
      { conclusion: "success", runner_id: RUNNER },
      { conclusion: "cancelled", runner_id: NO_RUNNER },
    ],
  };
};

const dispatchDirectoryOf = (args: readonly string[], workspaceArg: string): string => {
  if (Arr.contains(args, DISPATCH_PATH) && Arr.contains(args, "ref=main")) {
    return Str.slice(WORKSPACE_INPUT_PREFIX.length)(workspaceArg);
  }
  return "<invalid-dispatch>";
};

const earlierStateOf = ({ wismBefore }: WavesPlan): string => {
  if (wismBefore === "running") {
    return '"status":"in_progress","conclusion":null';
  }
  return '"status":"completed","conclusion":"failure"';
};

const publishRunsFor = (plan: WavesPlan): string => {
  if (plan.wismBefore === "none") {
    return '{"workflow_runs":[]}';
  }
  const attempt = pipe(
    Option.liftPredicate(LAST_ATTEMPT, () => plan.wismBefore === "no-runner-at-last"),
    Option.getOrElse(() => LAST_ATTEMPT - STEP),
  );
  return `{"workflow_runs":[{"id":${String(EARLIER_RUN)},"run_attempt":${String(attempt)},"display_title":"${RUN_NAME_PREFIX}libs/wism",${earlierStateOf(plan)},"head_sha":"${HEAD}"}]}`;
};

const withCall =
  (kind: keyof SimState, call: string) =>
  (state: SimState): SimState => ({ ...state, [kind]: [...state[kind], call] });

const readsOf = (
  plan: WavesPlan,
): Readonly<Record<string, Effect.Effect<ChildProcessSpawner.ChildProcessHandle>>> => ({
  [RUNS_PATH]: Effect.succeed(okHandle(publishRunsFor(plan))),
  [COMMIT_PATH]: Effect.succeed(okHandle(`${HEAD}\n`)),
  [JOBS_PATH]: jsonHandle(earlierJobsOf(plan)),
});

const writeOf = (args: readonly string[]): ((state: SimState) => SimState) => {
  const workspaceArg = pipe(args, Arr.findFirst(Str.startsWith(WORKSPACE_INPUT_PREFIX)));
  if (Option.isSome(workspaceArg)) {
    return withCall("dispatched", dispatchDirectoryOf(args, workspaceArg.value));
  }
  if (Arr.contains(args, RERUN_PATH)) {
    return withCall("reruns", RERUN_PATH);
  }
  return withCall("others", Arr.join(args, " "));
};

const spawnerForPlan = (
  plan: WavesPlan,
  stateRef: Ref.Ref<SimState>,
): ChildProcessSpawner.ChildProcessSpawner["Service"] =>
  ChildProcessSpawner.make((command) => {
    const args = argsOf(command);
    const reads = readsOf(plan);
    return pipe(
      args,
      Arr.findFirst((arg) => Rec.get(reads, arg)),
      Option.getOrElse(() =>
        Ref.update(stateRef, writeOf(args)).pipe(
          Effect.andThen(() => jsonHandle({ html_url: `https://github.com/${REPOSITORY}` })),
        ),
      ),
    );
  });

/** @hime5 msch.test.dispatch.initial-sim-state */
const INITIAL_SIM: SimState = { dispatched: [], reruns: [], others: [] };

/** @hime5 msch.test.dispatch.repo-config */
const repoConfig = ConfigProvider.fromEnvRecord({ GITHUB_REPOSITORY: REPOSITORY });

oracleProperty({
  id: "msch.publish-workspace.steps-of",
  owns: ["src/publish-workspace/dispatch-publish/due.ts#stepsOf"],
  law: {
    statement:
      "stepsOf maps each due workspace to a step whose needs contain only due workspace:* dependencies that publish to npm, ignoring non-npm and external dependencies.",
    authority: AUTHORITY,
    limits:
      "Evaluated on a 3-workspace set with random npm flags and workspace:* dependency edges.",
  },
  histories: {
    arbitrary: stepsPlanArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => {
    const mschNeeds: string[] = [];
    if (plan.mschNeedsFu4 && plan.fu4Npm) {
      mschNeeds.push("libs/fu4");
    }
    if (plan.mschNeedsWism && plan.wismNpm) {
      mschNeeds.push("libs/wism");
    }
    const fu4Needs: string[] = [];
    if (plan.fu4NeedsWism && plan.wismNpm) {
      fu4Needs.push("libs/wism");
    }
    return {
      steps: [
        { directory: "libs/msch", needs: mschNeeds },
        { directory: "libs/fu4", needs: fu4Needs },
        { directory: "libs/wism", needs: [] },
      ],
    };
  },
  driver: (plan, observe) => {
    const steps = stepsOf([
      {
        directory: "libs/msch",
        manifest: { name: "@r_masseater/msch", version: "1.0.0", dependencies: depsForMsch(plan) },
        npm: plan.mschNpm,
      },
      {
        directory: "libs/fu4",
        manifest: { name: "@r_masseater/fu4", version: "1.0.0", dependencies: depsForFu4(plan) },
        npm: plan.fu4Npm,
      },
      {
        directory: "libs/wism",
        manifest: { name: "@r_masseater/wism", version: "1.0.0", dependencies: {} },
        npm: plan.wismNpm,
      },
    ]);
    observe(
      "steps",
      pipe(
        steps,
        Arr.map((step) => ({ directory: step.directory, needs: [...step.needs] })),
      ),
    );
  },
  check: (_plan, observations, expected) =>
    checkField({
      observations,
      checkpoint: "steps",
      law: "stepsOf npm dependency needs",
      expected: expected.steps,
    }),
});

oracleProperty({
  id: "msch.publish-workspace.only-unacquired",
  owns: ["src/publish-workspace/dispatch-publish/dispatch.ts#onlyUnacquired"],
  law: {
    statement:
      "onlyUnacquired returns true if and only if the run concluded with failure, at least one job was cancelled without a runner, and no job failed or was cancelled after acquiring a runner.",
    authority: AUTHORITY,
    limits: "Evaluated on finished runs with up to 6 jobs and runner IDs 0 or 7.",
  },
  histories: {
    arbitrary: runPlanArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => ({
    eligible:
      plan.conclusion === "failure" &&
      pipe(plan.jobs, Arr.some(isUnacquiredJob)) &&
      !pipe(
        plan.jobs,
        Arr.some(
          (job) =>
            job.conclusion === "failure" ||
            (job.conclusion === "cancelled" && !isUnacquiredJob(job)),
        ),
      ),
  }),
  driver: (plan, observe) => {
    observe("eligible", onlyUnacquired(plan));
  },
  check: (_plan, observations, expected) =>
    checkField({
      observations,
      checkpoint: "eligible",
      law: "onlyUnacquired predicate",
      expected: expected.eligible,
    }),
});

oracleProperty({
  id: "msch.publish-workspace.start-first-wave",
  owns: ["src/publish-workspace/dispatch-publish/dispatch.ts#startFirstWave"],
  law: {
    statement:
      "startFirstWave starts one publish.yml run, in parallel, for each workspace that needs no other unpublished one, except for those with a publish run on this commit that still goes or ended without success, and waits for none of them. It re-runs such a run when it ended only because no runner took a job, up to its twentieth attempt, and asks GitHub for nothing else.",
    authority: AUTHORITY,
    limits:
      "Evaluated on 3-workspace dependency graphs with one earlier run of a workspace on this commit that still goes, failed, or got no runner on its nineteenth or twentieth attempt, using an in-memory ChildProcessSpawner.",
  },
  histories: {
    arbitrary: wavesPlanArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => expectedStart(plan),
  driver: (plan, observe) =>
    Effect.gen(function* runWaves() {
      const stateRef = yield* Ref.make<SimState>(INITIAL_SIM);
      yield* startFirstWave("main", dueWorkspacesFor(plan)).pipe(
        Effect.provideService(
          ChildProcessSpawner.ChildProcessSpawner,
          spawnerForPlan(plan, stateRef),
        ),
        Effect.provideService(ConfigProvider.ConfigProvider, repoConfig),
      );
      const state = yield* Ref.get(stateRef);
      observe("calls", state);
    }).pipe(Effect.runPromise),
  check: (_plan, observations, expected) =>
    checkField({
      observations,
      checkpoint: "calls",
      law: "startFirstWave starts exactly the workspaces that nothing holds back",
      expected,
    }),
});

/** @hime5 msch.test.dispatch.most-publish-runs */
const MOST_PUBLISH_RUNS = 5;

/** @hime5 msch.test.dispatch.publish-run-arb */
const publishRunArb = record({
  directory: constantFrom("libs/wism", "libs/fu4"),
  status: constantFrom("queued", "in_progress", "completed"),
  conclusion: constantFrom<Conclusion>("success", "failure", "cancelled"),
  head: constantFrom(HEAD, "other"),
});

const foundUnless = (published: boolean, id: number): readonly number[] => {
  if (published) {
    return [];
  }
  return [id];
};

/** @hime5 msch.test.dispatch.started-plan-arb */
const startedPlanArb = record({ runs: array(publishRunArb, { maxLength: MOST_PUBLISH_RUNS }) });

oracleProperty({
  id: "msch.publish-workspace.unpublished-run-of",
  owns: ["src/publish-workspace/dispatch-publish/dispatch.ts#unpublishedRunOf"],
  law: {
    statement:
      "unpublishedRunOf finds a run of a workspace if and only if the newest publish run that is titled with its directory and belongs to the commit being released is not completed or ended without success, and it finds that run; runs of older commits and older runs of this commit do not matter.",
    authority:
      "the 2026-12-25 finding that a version waited for a run of an older commit whose end starts nothing",
    limits: "Evaluated on up to 5 runs, newest first, of two workspaces on two commits.",
  },
  histories: {
    arbitrary: startedPlanArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: ({ runs }) => {
    for (const [id, { directory, status, conclusion, head }] of runs.entries()) {
      if (directory === "libs/wism" && head === HEAD) {
        return { found: foundUnless(status === "completed" && conclusion === "success", id) };
      }
    }
    return { found: [] };
  },
  driver: (plan, observe) => {
    const runs = pipe(
      plan.runs,
      Arr.map(({ directory, status, conclusion, head }, id) => ({
        id,
        run_attempt: INITIAL_ATTEMPT,
        display_title: `${RUN_NAME_PREFIX}${directory}`,
        status,
        conclusion,
        head_sha: head,
      })),
    );
    const found = unpublishedRunOf({ runs, head: HEAD })("libs/wism");
    observe(
      "found",
      pipe(
        found,
        Option.map(({ id }) => id),
        Option.toArray,
      ),
    );
  },
  check: (_plan, observations, expected) =>
    checkField({
      observations,
      checkpoint: "found",
      law: "unpublishedRunOf finds the newest run of this commit without success",
      expected: expected.found,
    }),
});

oracleProperty({
  id: "msch.publish-workspace.held-back",
  owns: ["src/publish-workspace/dispatch-publish/due.ts#heldBack"],
  law: {
    statement:
      "heldBack holds back every due workspace that publishes to npm and has itself changed since its version was set or depends on a workspace changed since its release, then every due npm workspace that needs one held back, and nothing else, so no version goes out smaller than its changes or pins a dependency whose version on npm lacks the changes it was built with.",
    authority: AUTHORITY,
    limits:
      "Evaluated on 3 due workspaces with random npm flags, workspace:* edges among them, random use of one released workspace that may have changed, and one due workspace that may have changed itself.",
  },
  histories: {
    arbitrary: heldPlanArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => ({ held: heldDirectories(plan) }),
  driver: (plan, observe) => {
    const due = heldDueFor(plan);
    const changed = changedFor(plan);
    observe("held", Arr.sort(heldBack(due, changed), Str.Order));
  },
  check: (_plan, observations, expected) =>
    checkField({
      observations,
      checkpoint: "held",
      law: "heldBack holds back npm workspaces that changed or whose dependencies changed since their release",
      expected: expected.held,
    }),
});
