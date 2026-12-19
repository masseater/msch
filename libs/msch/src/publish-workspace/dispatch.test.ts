import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import {
  Array as Arr,
  ConfigProvider,
  Effect,
  Fiber,
  Number as Num,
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
import { TestClock } from "effect/testing";
import { array, boolean, constantFrom, record } from "fast-check";

import {
  PublishFailed,
  heldBack,
  RUN_NAME_PREFIX,
  onlyUnacquired,
  publishInWaves,
  startedAlready,
  stepsOf,
} from "./dispatch.ts";
import type { Due } from "./dispatch.ts";

/** @hime5 msch.test.dispatch.runs */
const RUNS = 100;

/** @hime5 msch.test.dispatch.zero */
const ZERO = 0;

/** @hime5 msch.test.dispatch.one */
const ONE = 1;

/** @hime5 msch.test.dispatch.two */
const TWO = 2;

/** @hime5 msch.test.dispatch.runner-id */
const RUNNER = 7;

/** @hime5 msch.test.dispatch.fake-pid */
const FAKE_PID = 99;

/** @hime5 msch.test.dispatch.rerun-lag */
const RERUN_LAG = 2;

/** @hime5 msch.test.dispatch.watched */
const WATCHED = "1 hour";

/** @hime5 msch.test.dispatch.max-jobs */
const MAX_JOBS = 6;

/** @hime5 msch.test.dispatch.released-workspace */
const RELEASED = "@r_masseater/node-repo";

/** @hime5 msch.test.dispatch.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [ONE];

/** @hime5 msch.test.dispatch.authority */
const AUTHORITY = "libs/msch/AGENTS.md";

/** @hime5 msch.test.dispatch.repository */
const REPOSITORY = "example/ecosystems";

/** @hime5 msch.test.dispatch.workspace-prefix */
const WORKSPACE_INPUT_PREFIX = "inputs[workspace]=";

/** @hime5 msch.test.dispatch.run-path-prefix */
const RUN_PATH_PREFIX = `repos/${REPOSITORY}/actions/runs/`;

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

/** @hime5 msch.test.dispatch.wism-outcome */
type WismOutcome = "success" | "failure" | "unacquired-then-success";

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
}

/** @hime5 msch.test.dispatch.waves-plan */
interface WavesPlan {
  readonly emptyDue: boolean;
  readonly wait: boolean;
  readonly mschNeedsFu4: boolean;
  readonly mschNeedsWism: boolean;
  readonly fu4NeedsWism: boolean;
  readonly wismOutcome: WismOutcome;
  readonly fu4Fails: boolean;
  readonly wismRunning: boolean;
}

/** @hime5 msch.test.dispatch.field-check */
interface FieldCheck {
  readonly observations: readonly Observation[];
  readonly checkpoint: string;
  readonly law: string;
  readonly expected: unknown;
}

/** @hime5 msch.test.dispatch.run-entry */
interface RunEntry {
  readonly directory: string;
  readonly attempt: number;
  readonly lag: number;
}

/** @hime5 msch.test.dispatch.sim-state */
interface SimState {
  readonly nextId: number;
  readonly dispatched: readonly string[];
  readonly polled: readonly number[];
  readonly rerunIds: readonly number[];
  readonly runs: Readonly<Record<number, RunEntry>>;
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

const combineVerdicts = (verdicts: readonly Verdict[]): Verdict => {
  for (const verdict of verdicts) {
    if (verdict.kind === "violation") {
      return verdict;
    }
  }
  return pass;
};

const maxOf = (values: readonly number[]): number => {
  if (Arr.isReadonlyArrayNonEmpty(values)) {
    return Arr.max(values, Num.Order);
  }
  return ZERO;
};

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
});

/** @hime5 msch.test.dispatch.job-arb */
const jobArb = record({
  conclusion: constantFrom<Conclusion>("success", "failure", "cancelled", "skipped"),
  runner_id: constantFrom(ZERO, RUNNER),
});

/** @hime5 msch.test.dispatch.run-plan-arb */
const runPlanArb = record({
  conclusion: constantFrom<Conclusion>("failure", "cancelled", "success"),
  jobs: array(jobArb, { minLength: ZERO, maxLength: MAX_JOBS }),
});

/** @hime5 msch.test.dispatch.waves-plan-arb */
const wavesPlanArb = record({
  emptyDue: boolean(),
  wait: boolean(),
  mschNeedsFu4: boolean(),
  mschNeedsWism: boolean(),
  fu4NeedsWism: boolean(),
  wismOutcome: constantFrom<WismOutcome>("success", "failure", "unacquired-then-success"),
  fu4Fails: boolean(),
  wismRunning: boolean(),
});

const isUnacquiredJob = (job: JobPlan): boolean =>
  job.conclusion === "cancelled" && job.runner_id === ZERO;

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
  if (plan.releasedChanged) {
    return [RELEASED];
  }
  return [];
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
  const usesChanged = (npm: boolean, uses: boolean): boolean => npm && uses && plan.releasedChanged;
  const wism = usesChanged(plan.wismNpm, plan.wismUsesReleased);
  const fu4 =
    plan.fu4Npm && (usesChanged(plan.fu4Npm, plan.fu4UsesReleased) || (plan.fu4NeedsWism && wism));
  const msch =
    plan.mschNpm &&
    (usesChanged(plan.mschNpm, plan.mschUsesReleased) ||
      (plan.mschNeedsFu4 && fu4) ||
      (plan.mschNeedsWism && wism));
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

const fu4DepthOf = (plan: WavesPlan): number => {
  if (plan.fu4NeedsWism) {
    return ONE;
  }
  return ZERO;
};

const mschDepthOf = (plan: WavesPlan, fu4Depth: number): number => {
  const depths: number[] = [];
  if (plan.mschNeedsFu4) {
    depths.push(fu4Depth + ONE);
  }
  if (plan.mschNeedsWism) {
    depths.push(ONE);
  }
  return maxOf(depths);
};

const plannedWavesFor = (plan: WavesPlan): readonly (readonly string[])[] => {
  if (plan.emptyDue) {
    return [];
  }
  const fu4Depth = fu4DepthOf(plan);
  const mschDepth = mschDepthOf(plan, fu4Depth);
  const depths: Readonly<Record<string, number>> = {
    "libs/msch": mschDepth,
    "libs/fu4": fu4Depth,
    "libs/wism": ZERO,
  };
  const maxDepth = maxOf([mschDepth, fu4Depth]);
  const waves: (readonly string[])[] = [];
  for (let level = ZERO; level <= maxDepth; level += ONE) {
    waves.push(
      pipe(
        WORKSPACE_ORDER,
        Arr.filter((dir) => depths[dir] === level),
      ),
    );
  }
  return waves;
};

const waveFailsIn = (plan: WavesPlan, wave: readonly string[]): boolean =>
  (Arr.contains(wave, "libs/wism") && plan.wismOutcome === "failure") ||
  (Arr.contains(wave, "libs/fu4") && plan.fu4Fails);

/** @hime5 msch.test.dispatch.wave-outcome */
type WaveOutcome = "succeeded" | "publish-failed";

/** @hime5 msch.test.dispatch.expected-dispatch */
interface ExpectedDispatch {
  readonly outcome: WaveOutcome;
  readonly dispatched: readonly string[];
  readonly polled: boolean;
  readonly wismReruns: number;
}

const expectedWaitingResult = (
  plan: WavesPlan,
  waves: readonly (readonly string[])[],
): ExpectedDispatch => {
  const dispatched: string[] = [];
  let wismReruns = ZERO;
  for (const wave of waves) {
    dispatched.push(...wave);
    if (Arr.contains(wave, "libs/wism") && plan.wismOutcome === "unacquired-then-success") {
      wismReruns = ONE;
    }
    if (waveFailsIn(plan, wave)) {
      return { outcome: "publish-failed", dispatched, polled: true, wismReruns };
    }
  }
  return { outcome: "succeeded", dispatched, polled: true, wismReruns };
};

const expectedDispatchResult = (plan: WavesPlan): ExpectedDispatch =>
  Arr.matchLeft(plannedWavesFor(plan), {
    onEmpty: () => ({
      outcome: "succeeded" as const,
      dispatched: [],
      polled: false,
      wismReruns: ZERO,
    }),
    onNonEmpty: (first, rest) => {
      if (plan.wait) {
        return expectedWaitingResult(plan, [first, ...rest]);
      }
      return {
        outcome: "succeeded" as const,
        dispatched: pipe(
          first,
          Arr.filter((directory) => !(plan.wismRunning && directory === "libs/wism")),
        ),
        polled: false,
        wismReruns: ZERO,
      };
    },
  });

const bytesOf = (text: string): Stream.Stream<Uint8Array> => {
  if (Str.isEmpty(text)) {
    return Stream.empty;
  }
  return Stream.make(ENCODER.encode(text));
};

const okHandle = (stdout: string): ChildProcessSpawner.ChildProcessHandle => {
  const exitCode = ChildProcessSpawner.ExitCode(ZERO);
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

const runIdFromEndpoint = (endpoint: string): number => {
  const rest = Str.slice(RUN_PATH_PREFIX.length)(endpoint);
  const head = Arr.headNonEmpty(Str.split(rest, "/"));
  return Number(head);
};

const entryFor = (state: SimState, id: number): RunEntry => {
  const entry = state.runs[id];
  if (Predicate.isUndefined(entry)) {
    return { directory: "", attempt: ONE, lag: ZERO };
  }
  return entry;
};

const conclusionOf = (plan: WavesPlan, directory: string, attempt: number): string => {
  if (directory === "libs/wism") {
    if (plan.wismOutcome === "failure") {
      return "failure";
    }
    if (plan.wismOutcome === "unacquired-then-success" && attempt === ONE) {
      return "failure";
    }
    return "success";
  }
  if (directory === "libs/fu4" && plan.fu4Fails) {
    return "failure";
  }
  return "success";
};

const jsonHandle = (value: unknown): Effect.Effect<ChildProcessSpawner.ChildProcessHandle> =>
  encodeJson(value).pipe(Effect.map(okHandle));

const jobsBodyOf = (plan: WavesPlan, directory: string, attempt: number): unknown => {
  if (
    directory === "libs/wism" &&
    plan.wismOutcome === "unacquired-then-success" &&
    attempt === ONE
  ) {
    return { jobs: [{ conclusion: "cancelled", runner_id: ZERO }] };
  }
  const conclusion = conclusionOf(plan, directory, attempt);
  return { jobs: [{ conclusion, runner_id: RUNNER }] };
};

const dispatchDirectoryOf = (args: readonly string[], workspaceArg: string): string => {
  if (Arr.contains(args, DISPATCH_PATH) && Arr.contains(args, "ref=main")) {
    return Str.slice(WORKSPACE_INPUT_PREFIX.length)(workspaceArg);
  }
  return "<invalid-dispatch>";
};

const handleDispatchCall = (
  stateRef: Ref.Ref<SimState>,
  args: readonly string[],
  workspaceArg: string,
): Effect.Effect<ChildProcessSpawner.ChildProcessHandle> =>
  Effect.gen(function* recordDispatch() {
    const directory = dispatchDirectoryOf(args, workspaceArg);
    const id = yield* Ref.modify(stateRef, (state) => [
      state.nextId,
      {
        ...state,
        nextId: state.nextId + ONE,
        dispatched: [...state.dispatched, directory],
        runs: { ...state.runs, [state.nextId]: { directory, attempt: ONE, lag: ZERO } },
      },
    ]);
    return yield* jsonHandle({
      workflow_run_id: id,
      html_url: `https://github.com/${REPOSITORY}/actions/runs/${String(id)}`,
    });
  });

const withAttemptTwo = (state: SimState, id: number): SimState => {
  const current = state.runs[id];
  if (Predicate.isUndefined(current)) {
    return { ...state, rerunIds: [...state.rerunIds, id] };
  }
  const runs = { ...state.runs, [id]: { ...current, attempt: TWO, lag: RERUN_LAG } };
  return { ...state, rerunIds: [...state.rerunIds, id], runs };
};

const runStateOf = (
  plan: WavesPlan,
  { directory, attempt, lag }: RunEntry,
): Effect.Effect<ChildProcessSpawner.ChildProcessHandle> => {
  if (lag === RERUN_LAG) {
    return jsonHandle({
      status: "completed",
      conclusion: conclusionOf(plan, directory, attempt - ONE),
      run_attempt: attempt - ONE,
    });
  }
  if (lag > ZERO) {
    return Effect.succeed(
      okHandle(`{"status":"queued","conclusion":null,"run_attempt":${String(attempt)}}`),
    );
  }
  return jsonHandle({
    status: "completed",
    conclusion: conclusionOf(plan, directory, attempt),
    run_attempt: attempt,
  });
};

const pollRunState = (
  plan: WavesPlan,
  stateRef: Ref.Ref<SimState>,
  id: number,
): Effect.Effect<ChildProcessSpawner.ChildProcessHandle> =>
  Effect.gen(function* readState() {
    const entry = yield* Ref.modify(stateRef, (current) => {
      const polled = entryFor(current, id);
      const runs = { ...current.runs, [id]: { ...polled, lag: Num.max(ZERO, polled.lag - ONE) } };
      return [polled, { ...current, polled: [...current.polled, id], runs }];
    });
    return yield* runStateOf(plan, entry);
  });

const handleRunCall = (
  plan: WavesPlan,
  stateRef: Ref.Ref<SimState>,
  endpoint: string,
): Effect.Effect<ChildProcessSpawner.ChildProcessHandle> =>
  Effect.gen(function* recordRunCall() {
    const id = runIdFromEndpoint(endpoint);
    if (Str.endsWith("/rerun-failed-jobs")(endpoint)) {
      yield* Ref.update(stateRef, (state) => withAttemptTwo(state, id));
      return okHandle("{}");
    }
    if (Str.includes("/jobs")(endpoint)) {
      const state = yield* Ref.get(stateRef);
      const entry = entryFor(state, id);
      return yield* jsonHandle(jobsBodyOf(plan, entry.directory, entry.attempt));
    }
    return yield* pollRunState(plan, stateRef, id);
  });

const publishRunsFor = (plan: WavesPlan): string => {
  if (!plan.wismRunning) {
    return '{"workflow_runs":[]}';
  }
  return `{"workflow_runs":[{"display_title":"${RUN_NAME_PREFIX}libs/wism","status":"in_progress","conclusion":null,"head_sha":"${HEAD}"}]}`;
};

const spawnerForPlan = (
  plan: WavesPlan,
  stateRef: Ref.Ref<SimState>,
): ChildProcessSpawner.ChildProcessSpawner["Service"] =>
  ChildProcessSpawner.make((command) => {
    const args = argsOf(command);
    const workspaceArg = pipe(
      args,
      Arr.findFirst((arg) => Str.startsWith(WORKSPACE_INPUT_PREFIX)(arg)),
    );
    if (Option.isSome(workspaceArg)) {
      return handleDispatchCall(stateRef, args, workspaceArg.value);
    }
    if (Arr.contains(args, RUNS_PATH)) {
      return Effect.succeed(okHandle(publishRunsFor(plan)));
    }
    if (Arr.contains(args, COMMIT_PATH)) {
      return Effect.succeed(okHandle(`${HEAD}\n`));
    }
    const endpoint = pipe(
      args,
      Arr.findFirst((arg) => Str.startsWith(RUN_PATH_PREFIX)(arg)),
      Option.getOrElse(() => ""),
    );
    return handleRunCall(plan, stateRef, endpoint);
  });

const wismRerunsIn = (state: SimState): number =>
  pipe(
    Rec.toEntries(state.runs),
    Arr.findFirst(([, value]) => value.directory === "libs/wism"),
    Option.map(([key]) => Number(key)),
    Option.match({
      onNone: () => ZERO,
      onSome: (id) =>
        pipe(
          state.rerunIds,
          Arr.filter((rerun) => rerun === id),
        ).length,
    }),
  );

/** @hime5 msch.test.dispatch.initial-sim-state */
const INITIAL_SIM: SimState = {
  nextId: ONE,
  dispatched: [],
  polled: [],
  rerunIds: [],
  runs: {},
};

/** @hime5 msch.test.dispatch.repo-config */
const repoConfig = ConfigProvider.fromEnvRecord({ GITHUB_REPOSITORY: REPOSITORY });

oracleProperty({
  id: "msch.publish-workspace.steps-of",
  owns: ["src/publish-workspace/dispatch.ts#stepsOf"],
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
  owns: ["src/publish-workspace/dispatch.ts#onlyUnacquired"],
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
  id: "msch.publish-workspace.publish-in-waves",
  owns: ["src/publish-workspace/dispatch.ts#publishInWaves"],
  law: {
    statement:
      "publishInWaves dispatches independent publish.yml runs per workspace in topological dependency waves; without --wait it dispatches in parallel, with zero polling, the workspaces of wave 1 that have no publish run still going, and with --wait it dispatches wave by wave, re-runs an unacquired run once and waits for its new attempt even while GitHub still reports the old one, and fails with PublishFailed without dispatching downstream waves when a wave fails.",
    authority: AUTHORITY,
    limits:
      "Evaluated on 3-workspace dependency graphs with wait on/off, unacquired rerun whose new attempt shows only after the old one and a queued state, and wave failure scenarios using an in-memory ChildProcessSpawner under a test clock.",
  },
  histories: {
    arbitrary: wavesPlanArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => expectedDispatchResult(plan),
  driver: (plan, observe) =>
    Effect.gen(function* runWaves() {
      const stateRef = yield* Ref.make<SimState>(INITIAL_SIM);
      const fiber = yield* publishInWaves({
        ref: "main",
        due: dueWorkspacesFor(plan),
        wait: plan.wait,
      }).pipe(
        Effect.as("succeeded" as const),
        Effect.catchIf(Schema.is(PublishFailed), () => Effect.succeed("publish-failed" as const)),
        Effect.catchCause(() => Effect.succeed("other-error" as const)),
        Effect.provideService(
          ChildProcessSpawner.ChildProcessSpawner,
          spawnerForPlan(plan, stateRef),
        ),
        Effect.provideService(ConfigProvider.ConfigProvider, repoConfig),
        Effect.forkChild,
      );
      yield* TestClock.adjust(WATCHED);
      const outcome = yield* Fiber.join(fiber);
      const finalState = yield* Ref.get(stateRef);
      observe("outcome", outcome);
      observe("dispatched", [...finalState.dispatched]);
      observe("polled", Arr.isReadonlyArrayNonEmpty(finalState.polled));
      observe("wismReruns", wismRerunsIn(finalState));
    }).pipe(Effect.provide(TestClock.layer()), Effect.runPromise),
  check: (_plan, observations, expected) =>
    combineVerdicts([
      checkField({
        observations,
        checkpoint: "outcome",
        law: "publishInWaves success or PublishFailed on wave failure",
        expected: expected.outcome,
      }),
      checkField({
        observations,
        checkpoint: "dispatched",
        law: "publishInWaves dispatches exact workspaces in wave order",
        expected: expected.dispatched,
      }),
      checkField({
        observations,
        checkpoint: "polled",
        law: "publishInWaves polls only when --wait is enabled and due is non-empty",
        expected: expected.polled,
      }),
      checkField({
        observations,
        checkpoint: "wismReruns",
        law: "publishInWaves reruns an unacquired run once, only when waiting, and waits for the new attempt before reading it",
        expected: expected.wismReruns,
      }),
    ]),
});

/** @hime5 msch.test.dispatch.started-plan-arb */
const startedPlanArb = record({
  directory: constantFrom("libs/wism", "libs/fu4"),
  status: constantFrom("queued", "in_progress", "completed"),
  conclusion: constantFrom<Conclusion>("success", "failure", "cancelled"),
  head: constantFrom(HEAD, "other"),
});

oracleProperty({
  id: "msch.publish-workspace.started-already",
  owns: ["src/publish-workspace/dispatch.ts#startedAlready"],
  law: {
    statement:
      "startedAlready holds for a workspace if and only if a publish run titled with its directory is not completed, or failed on the commit being released.",
    authority: AUTHORITY,
    limits: "Evaluated on one run that is titled for the workspace or for another one.",
  },
  histories: {
    arbitrary: startedPlanArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => ({
    started:
      plan.directory === "libs/wism" &&
      (plan.status !== "completed" || (plan.conclusion === "failure" && plan.head === HEAD)),
  }),
  driver: (plan, observe) => {
    const run = {
      display_title: `${RUN_NAME_PREFIX}${plan.directory}`,
      status: plan.status,
      conclusion: plan.conclusion,
      head_sha: plan.head,
    };
    observe("started", startedAlready({ runs: [run], head: HEAD })("libs/wism"));
  },
  check: (_plan, observations, expected) =>
    checkField({
      observations,
      checkpoint: "started",
      law: "startedAlready predicate",
      expected: expected.started,
    }),
});

oracleProperty({
  id: "msch.publish-workspace.held-back",
  owns: ["src/publish-workspace/dispatch.ts#heldBack"],
  law: {
    statement:
      "heldBack holds back every due workspace that publishes to npm and depends on a workspace changed since its release, then every due npm workspace that needs one held back, and nothing else, so no published version pins a dependency whose version on npm lacks the changes it was built with.",
    authority: AUTHORITY,
    limits:
      "Evaluated on 3 due workspaces with random npm flags, workspace:* edges among them, and random use of one released workspace that may have changed.",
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
      law: "heldBack holds back npm workspaces whose dependencies changed since their release",
      expected: expected.held,
    }),
});
