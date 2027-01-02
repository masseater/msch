import { stripVTControlCharacters } from "node:util";

import { idleCoresBetween, sampleCpu } from "@r_masseater/repo-kit/load";
import type { FileSystem } from "effect";
import {
  Array as Arr,
  Clock,
  Config,
  Console,
  Duration,
  Effect,
  Option,
  Queue,
  Ref,
  Stream,
  pipe,
} from "effect";
import { ChildProcess } from "effect/process";
import type { ChildProcessSpawner } from "effect/process";

import { admittedIn, blocked, idsIn, ready, withState, withoutKey } from "./load-scheduler.ts";
import type { Board, Capacity, Load, TaskState } from "./load-scheduler.ts";
import { cacheReportOf, isLockedOut } from "./verify-cache.ts";
import type { NumberRecord } from "./verify-json.ts";
import {
  expectedBytes,
  headroomBytes,
  limitBytes,
  processRows,
  reservedBytes,
  shareBytes,
  treeBytes,
  usedBytes,
} from "./verify-memory.ts";
import type { ProcessRow } from "./verify-memory.ts";
import { boardOf, weigher } from "./verify-plan.ts";
import type { Plan, ScheduledTask } from "./verify-plan.ts";

type CpuSample = ReturnType<typeof sampleCpu>;

/** @hime5 msch.verify-run.success */
const SUCCESS = 0;

/** @hime5 msch.verify-run.no-bytes */
const NO_BYTES = 0;

/** @hime5 msch.verify-run.vacant */
const VACANT = 0;

/** @hime5 msch.verify-run.never */
const NEVER = 0;

/** @hime5 msch.verify-run.shown-decimals */
const SHOWN_DECIMALS = 1;

/** @hime5 msch.verify-run.sample-seconds */
const SAMPLE_SECONDS = 1;

/** @hime5 msch.verify-run.mebibyte */
const MEBIBYTE = 1_048_576;

/** @hime5 msch.verify-run.locked-retries */
const LOCKED_RETRIES = 5;

/** @hime5 msch.verify-run.finished */
interface Finished {
  readonly id: string;
  readonly verdict: TaskState;
}

/** @hime5 msch.verify-run.attempt */
interface Attempt {
  readonly text: string;
  readonly verdict: TaskState;
}

/** @hime5 msch.verify-run.run-context */
interface RunContext {
  readonly tasks: ReadonlyMap<string, ScheduledTask>;
  readonly peaks: NumberRecord;
  readonly pids: Ref.Ref<ReadonlyMap<string, number>>;
  readonly observed: Ref.Ref<ReadonlyMap<string, number>>;
  readonly finished: Queue.Queue<Finished>;
  readonly env: Readonly<Record<string, string>>;
}

/** @hime5 msch.verify-run.run */
interface Run {
  readonly board: Board;
  readonly current: ReadonlyMap<string, number>;
  readonly readySince: ReadonlyMap<string, number>;
  readonly deferred: ReadonlySet<string>;
  readonly used: number;
  readonly sampledAt: number;
}

/** @hime5 msch.verify-run.outcome */
export interface Outcome {
  readonly board: Board;
  readonly observed: ReadonlyMap<string, number>;
}

/** @hime5 msch.verify-run.admission */
interface Admission {
  readonly waitedMillis: number;
  readonly expectedBytes: number;
}

/** @hime5 msch.verify-run.advanced */
interface Advanced {
  readonly run: Run;
  readonly sample: CpuSample;
}

/** @hime5 msch.verify-run.load-query */
interface LoadQuery {
  readonly ctx: RunContext;
  readonly run: Run;
  readonly idleCores: number;
  readonly id: string;
}

/** @hime5 msch.verify-run.schedule */
export interface Schedule {
  readonly plan: Plan;
  readonly durations: NumberRecord;
  readonly tasks: readonly ScheduledTask[];
  readonly peaks: NumberRecord;
  readonly env: Readonly<Record<string, string>>;
}

const megabytes = (bytes: number): string => String(Math.round(bytes / MEBIBYTE));

const running = (run: Run): readonly string[] => idsIn(run.board, "running");

const verdictOf = (code: number): TaskState => {
  if (code === SUCCESS) {
    return "passed";
  }
  return "failed";
};

const failedVerdict = (): TaskState => "failed";

/** @hime5 msch.verify-run.grouped */
const grouped = Config.Boolean("GITHUB_ACTIONS").pipe(Config.withDefault(false));

const logged = (task: ScheduledTask, verdict: TaskState, text: string): Effect.Effect<void> =>
  pipe(
    grouped,
    Effect.orElseSucceed(() => false),
    Effect.flatMap((inGroup) => {
      if (inGroup) {
        return Console.log(`::group::${task.id} ${verdict}\n${text}\n::endgroup::`);
      }
      return Console.log(`msch verify: ${task.id} ${verdict}\n${text}`);
    }),
  );

const lockedOut = ({ text, verdict }: Attempt): boolean =>
  verdict === "failed" && isLockedOut(text);

const attempted = Effect.fnUntraced(function* attempted(ctx: RunContext, task: ScheduledTask) {
  const handle = yield* ChildProcess.make(
    "vp",
    ["run", "--fail-if-no-match", "--ignore-depends-on", "--log", "grouped", ...task.args],
    { stdin: "ignore", stdout: "pipe", stderr: "pipe", extendEnv: true, env: ctx.env },
  );
  yield* Ref.update(
    ctx.pids,
    (pids) => new Map<string, number>([...pids, [task.id, Number(handle.pid)]]),
  );
  const output = handle.stdout.pipe(
    Stream.merge(handle.stderr),
    Stream.decodeText,
    Stream.mkString,
    Effect.map(stripVTControlCharacters),
  );
  const [text, code] = yield* Effect.all([output, handle.exitCode], { concurrency: "unbounded" });
  const attempt: Attempt = { text, verdict: verdictOf(Number(code)) };
  return attempt;
}, Effect.scoped);

const lockNoted = (task: ScheduledTask, attempt: Attempt): Effect.Effect<void> => {
  if (lockedOut(attempt)) {
    return Console.error(`msch verify: ${task.id} found the task cache of vp locked`);
  }
  return Effect.void;
};

const executed = (
  ctx: RunContext,
  task: ScheduledTask,
): Effect.Effect<TaskState, never, ChildProcessSpawner.ChildProcessSpawner> =>
  attempted(ctx, task).pipe(
    Effect.tap((attempt) => lockNoted(task, attempt)),
    Effect.repeat({ while: lockedOut, times: LOCKED_RETRIES }),
    Effect.tap(({ text, verdict }) => logged(task, verdict, text)),
    Effect.map(({ verdict }) => verdict),
    Effect.tapError((failure) =>
      Console.error(`msch verify: ${task.id} could not run: ${String(failure)}`),
    ),
    Effect.orElseSucceed(failedVerdict),
  );

const peakNoted = (observed: ReadonlyMap<string, number>, id: string): Effect.Effect<void> =>
  Option.match(Option.fromNullishOr(observed.get(id)), {
    onNone: () => Effect.void,
    onSome: (peak) => Effect.annotateCurrentSpan({ "msch.verify.memory.peak": peak }),
  });

const cacheSpanAttributes = (
  report: Effect.Success<ReturnType<typeof cacheReportOf>>,
): Readonly<Record<string, string>> => {
  if (report.kind === "not-hit") {
    return { "msch.verify.cache.status": report.status, "msch.verify.cache.reason": report.reason };
  }
  return { "msch.verify.cache.status": report.kind, "msch.verify.cache.reason": "" };
};

const cacheNoted = (
  ctx: RunContext,
  task: ScheduledTask,
): Effect.Effect<void, never, ChildProcessSpawner.ChildProcessSpawner> =>
  cacheReportOf({ args: task.args, env: ctx.env, cwd: Option.none() }).pipe(
    Effect.flatMap((report) => Effect.annotateCurrentSpan(cacheSpanAttributes(report))),
  );

const launched = Effect.fn(function* launched(
  ctx: RunContext,
  task: ScheduledTask,
  admission: Admission,
) {
  yield* Effect.annotateCurrentSpan({
    "msch.verify.task": task.id,
    "msch.verify.wait.duration": Duration.toSeconds(Duration.millis(admission.waitedMillis)),
    "msch.verify.memory.expected": admission.expectedBytes,
  });
  yield* cacheNoted(ctx, task);
  const verdict = yield* executed(ctx, task).pipe(
    Effect.ensuring(Ref.update(ctx.pids, (pids) => withoutKey(pids, task.id))),
  );
  const observed = yield* Ref.get(ctx.observed);
  yield* peakNoted(observed, task.id);
  yield* Queue.offer(ctx.finished, { id: task.id, verdict });
});

const launch = (
  ctx: RunContext,
  id: string,
  admission: Admission,
): Effect.Effect<void, never, ChildProcessSpawner.ChildProcessSpawner> =>
  pipe(
    Option.fromNullishOr(ctx.tasks.get(id)),
    Option.match({
      onNone: () => Effect.void,
      onSome: (task) => launched(ctx, task, admission).pipe(Effect.forkChild, Effect.asVoid),
    }),
  );

const settled = (run: Run, event: Option.Option<Finished>): Run =>
  Option.match(event, {
    onNone: () => run,
    onSome: ({ id, verdict }) => ({ ...run, board: withState(run.board, id, verdict) }),
  });

const skippedBlocked = (run: Run): Run => {
  const targets = pipe(
    idsIn(run.board, "waiting"),
    Arr.filter((task) => blocked(run.board, task)),
  );
  return Arr.matchLeft(targets, {
    onEmpty: () => run,
    onNonEmpty: () =>
      skippedBlocked({
        ...run,
        board: Arr.reduce(targets, run.board, (board, task) => withState(board, task, "skipped")),
      }),
  });
};

const bytesOf = (
  rows: readonly ProcessRow[],
  pids: ReadonlyMap<string, number>,
): ReadonlyMap<string, number> =>
  new Map(
    pipe(
      [...pids],
      Arr.map(([task, pid]): readonly [string, number] => [task, treeBytes(rows, pid)]),
    ),
  );

const peaked = (
  observed: ReadonlyMap<string, number>,
  bytes: ReadonlyMap<string, number>,
): ReadonlyMap<string, number> => {
  const seen = pipe(
    [...bytes],
    Arr.map(([task, size]): readonly [string, number] => [
      task,
      Math.max(size, observed.get(task) ?? NO_BYTES),
    ]),
  );
  return new Map([...observed, ...seen]);
};

const readied = (run: Run): Run => {
  const fresh = pipe(
    ready(run.board),
    Arr.filter((id) => !run.readySince.has(id)),
    Arr.map((id): readonly [string, number] => [id, run.sampledAt]),
  );
  return { ...run, readySince: new Map([...run.readySince, ...fresh]) };
};

const currentOf = (run: Run): ReadonlyMap<string, number> =>
  new Map(
    pipe(
      running(run),
      Arr.map((task): readonly [string, number] => [task, run.current.get(task) ?? NO_BYTES]),
    ),
  );

const capacityOf = (ctx: RunContext, run: Run, idleCores: number): Capacity => ({
  running: running(run).length,
  idleCores,
  headroomBytes: headroomBytes({
    usedBytes: run.used,
    reservedBytes: reservedBytes(currentOf(run), ctx.peaks, shareBytes()),
    limitBytes: limitBytes(),
  }),
});

const expectedOf =
  (ctx: RunContext) =>
  (id: string): number =>
    expectedBytes(ctx.peaks, id, shareBytes());

const loadOf = ({ ctx, run, idleCores, id }: LoadQuery): Load => ({
  ...capacityOf(ctx, run, idleCores),
  expectedBytes: expectedOf(ctx)(id),
});

const announced = (query: LoadQuery): Effect.Effect<void> => {
  const load = loadOf(query);
  const cores = load.idleCores.toFixed(SHOWN_DECIMALS);
  const free = megabytes(load.headroomBytes);
  const needed = megabytes(load.expectedBytes);
  return Console.error(
    `msch verify: ${query.id} waits until the load allows it (${cores} idle cores, ${free} MiB of memory free, ${needed} MiB expected)`,
  );
};

const deferring = (ctx: RunContext, run: Run, idleCores: number): Effect.Effect<Run> =>
  Option.match(Arr.head(ready(run.board)), {
    onNone: () => Effect.succeed(run),
    onSome: (id) => {
      if (run.deferred.has(id)) {
        return Effect.succeed(run);
      }
      return announced({ ctx, run, idleCores, id }).pipe(
        Effect.as({ ...run, deferred: new Set([...run.deferred, id]) }),
      );
    },
  });

const admissionOf = (ctx: RunContext, run: Run, id: string): Admission => ({
  waitedMillis: run.sampledAt - (run.readySince.get(id) ?? run.sampledAt),
  expectedBytes: expectedOf(ctx)(id),
});

const started = (
  ctx: RunContext,
  run: Run,
  id: string,
): Effect.Effect<Run, never, ChildProcessSpawner.ChildProcessSpawner> =>
  launch(ctx, id, admissionOf(ctx, run, id)).pipe(
    Effect.as({ ...run, board: withState(run.board, id, "running") }),
  );

const admitted = (
  ctx: RunContext,
  run: Run,
  idleCores: number,
): Effect.Effect<Run, never, ChildProcessSpawner.ChildProcessSpawner> =>
  Arr.matchLeft(admittedIn(ready(run.board), capacityOf(ctx, run, idleCores), expectedOf(ctx)), {
    onEmpty: () => deferring(ctx, run, idleCores),
    onNonEmpty: (first, rest) =>
      Effect.reduce(
        [first, ...rest],
        () => run,
        (current, id) => started(ctx, current, id),
      ),
  });

const waitedFor = (ctx: RunContext, run: Run): Effect.Effect<Option.Option<Finished>> => {
  if (running(run).length === VACANT) {
    return Effect.succeedNone;
  }
  return Queue.take(ctx.finished).pipe(Effect.timeoutOption(Duration.seconds(SAMPLE_SECONDS)));
};

const advanced = Effect.fn(function* advanced(
  ctx: RunContext,
  run: Run,
  before: CpuSample,
): Effect.fn.Return<
  Advanced,
  never,
  ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem
> {
  const event = yield* waitedFor(ctx, run);
  const sampledAt = yield* Clock.currentTimeMillis;
  const rows = yield* processRows;
  const pids = yield* Ref.get(ctx.pids);
  const after = sampleCpu();
  const bytes = bytesOf(rows, pids);
  yield* Ref.update(ctx.observed, (observed) => peaked(observed, bytes));
  const sampled = { ...settled(run, event), current: bytes, used: usedBytes(rows), sampledAt };
  const next = yield* admitted(
    ctx,
    readied(skippedBlocked(sampled)),
    idleCoresBetween(before, after),
  );
  return { run: next, sample: after };
});

const finishedRun = (run: Run): boolean =>
  running(run).length === VACANT && ready(run.board).length === VACANT;

const looped = (
  ctx: RunContext,
  run: Run,
  sample: CpuSample,
): Effect.Effect<Run, never, ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem> =>
  Effect.suspend(() => {
    if (finishedRun(run)) {
      return Effect.succeed(run);
    }
    return advanced(ctx, run, sample).pipe(
      Effect.flatMap((next) => looped(ctx, next.run, next.sample)),
    );
  });

const runOf = (board: Board): Run => ({
  board,
  current: new Map<string, number>(),
  readySince: new Map<string, number>(),
  deferred: new Set<string>(),
  used: NO_BYTES,
  sampledAt: NEVER,
});

/** @internal */
export const scheduled = Effect.fn(function* scheduled({
  plan,
  durations,
  tasks,
  peaks,
  env,
}: Schedule) {
  const pids = yield* Ref.make<ReadonlyMap<string, number>>(new Map<string, number>());
  const observed = yield* Ref.make<ReadonlyMap<string, number>>(new Map<string, number>());
  const finished = yield* Queue.unbounded<Finished>();
  const entries = pipe(
    tasks,
    Arr.map((task): readonly [string, ScheduledTask] => [task.id, task]),
  );
  const ctx: RunContext = { tasks: new Map(entries), peaks, pids, observed, finished, env };
  const board = boardOf(plan, tasks, weigher(durations));
  const run = yield* looped(ctx, runOf(board), sampleCpu());
  const seen = yield* Ref.get(observed);
  const outcome: Outcome = { board: run.board, observed: seen };
  return outcome;
});
