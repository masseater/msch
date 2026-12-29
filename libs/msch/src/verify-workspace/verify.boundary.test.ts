import { layer as nodeServicesLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import {
  Array as Arr,
  Effect,
  FileSystem,
  Layer,
  Path,
  Schema,
  Stream,
  String as Str,
  pipe,
} from "effect";
import { ChildProcess } from "effect/process";
import { expect } from "vite-plus/test";

/** @hime5 msch.test.verify-boundary.timeout */
const TIMEOUT = 120_000;

/** @hime5 msch.test.verify-boundary.passed */
const PASSED = 0;

/** @hime5 msch.test.verify-boundary.failed */
const FAILED = 1;

/** @hime5 msch.test.verify-boundary.one-chunk */
const ONE_CHUNK = 1;

/** @hime5 msch.test.verify-boundary.no-notes */
const NO_NOTES = 0;

/** @hime5 msch.test.verify-boundary.package-json */
const PACKAGE_JSON = '{"name":"verify-fixture","private":true,"type":"module"}\n';

/** @hime5 msch.test.verify-boundary.passing-task */
const PASSING = { command: "node -e 0" };

/** @hime5 msch.test.verify-boundary.killed-task */
const KILLED = { command: `node -e "process.kill(process.pid, 'SIGKILL')"` };

/** @hime5 msch.test.verify-boundary.runner-killed-task */
const RUNNER_KILLED = { command: `node -e "process.kill(process.ppid, 'SIGKILL')"` };

/** @hime5 msch.test.verify-boundary.task */
interface Task {
  readonly command: string | readonly [];
  readonly dependsOn?: readonly string[];
}

/** @hime5 msch.test.verify-boundary.tasks */
type Tasks = Readonly<Record<string, Task>>;

/** @hime5 msch.test.verify-boundary.whole */
const WHOLE: Tasks = { lint: PASSING, verify: { command: [], dependsOn: ["lint"] } };

/** @hime5 msch.test.verify-boundary.empty */
const EMPTY: Tasks = { lint: { command: [] }, verify: { command: [], dependsOn: ["lint"] } };

/** @hime5 msch.test.verify-boundary.broken */
const BROKEN: Tasks = {
  lint: PASSING,
  build: KILLED,
  types: { ...PASSING, dependsOn: ["build"] },
  verify: { command: [], dependsOn: ["lint", "types"] },
};

/** @hime5 msch.test.verify-boundary.uneven */
const UNEVEN: Tasks = {
  alpha: { command: 'node -e "setTimeout(() => {}, 1000)"' },
  bravo: PASSING,
  charlie: PASSING,
  verify: { command: [], dependsOn: ["alpha", "bravo", "charlie"] },
};

/** @hime5 msch.test.verify-boundary.removing */
const REMOVING: Tasks = {
  clean: { command: `node -e "fs.rmSync('libs/app', { recursive: true })"` },
  verify: { command: [], dependsOn: ["clean", "app#check"] },
};

/** @hime5 msch.test.verify-boundary.lock-found */
const LOCK_FOUND = "found the task cache of vp locked";

/** @hime5 msch.test.verify-boundary.locker */
const LOCKER = `
import { globSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
const [file] = globSync("node_modules/.vite/task-cache/*/cache.db");
const db = new DatabaseSync(file);
db.exec("BEGIN IMMEDIATE");
console.log("locked");
setInterval(() => {}, 1000);
`;

const encodeJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

const textOf = <Failure>(
  stream: Stream.Stream<Uint8Array, Failure>,
): Effect.Effect<string, Failure> => stream.pipe(Stream.decodeText(), Stream.mkString);

const configWith = Effect.fn(function* configWith(tasks: Tasks, before: string) {
  const json = yield* encodeJson({ run: { cache: false, tasks } });
  return `${before}export default structuredClone(${json});\n`;
});

const repositoryWith = Effect.fn(function* repositoryWith(tasks: Tasks, before: string) {
  const config = yield* configWith(tasks, before);
  return yield* gitRepositoryWith({ "package.json": PACKAGE_JSON, "vite.config.ts": config });
});

/** @hime5 msch.test.verify-boundary.cached-repository */
const cachedRepository = Effect.gen(function* cachedRepository() {
  const json = yield* encodeJson({ run: { cache: { tasks: true }, tasks: UNEVEN } });
  const config = `export default ${json};\n`;
  return yield* gitRepositoryWith({ "package.json": PACKAGE_JSON, "vite.config.ts": config });
});

const startedVerify = Effect.fn(function* startedVerify(root: string, args: readonly string[]) {
  const path = yield* Path.Path;
  const cli = path.join(import.meta.dirname, "..", "..", "bin", "msch.ts");
  return yield* ChildProcess.make(process.execPath, [cli, "verify", ...args], {
    cwd: root,
    extendEnv: true,
    stdin: "ignore",
  });
});

const verified = Effect.fn(function* verified(root: string, args: readonly string[]) {
  const handle = yield* startedVerify(root, args);
  const [stdout, stderr, code] = yield* Effect.all(
    [textOf(handle.stdout), textOf(handle.stderr), handle.exitCode],
    { concurrency: "unbounded" },
  );
  return { code: Number(code), stdout, stderr };
}, Effect.scoped);

/** @hime5 msch.test.verify-boundary.passes */
const passesWhenEveryTaskPassed = Effect.gen(function* passesWhenEveryTaskPassed() {
  const root = yield* repositoryWith(WHOLE, "");
  const { code, stdout } = yield* verified(root, ["verify"]);

  expect(stdout).toContain("msch verify: lint passed");
  expect(code).toBe(PASSED);
});

const failsWhenKilled = Effect.fn(function* failsWhenKilled(build: Task) {
  const root = yield* repositoryWith({ ...BROKEN, build }, "");
  const { code, stderr } = yield* verified(root, ["verify"]);

  expect(stderr).toContain("msch verify: failed build");
  expect(stderr).toContain("not run because a task they depend on failed: types");
  expect(code).toBe(FAILED);
});

/** @hime5 msch.test.verify-boundary.no-plan */
const failsWithoutAPlan = Effect.gen(function* failsWithoutAPlan() {
  const root = yield* repositoryWith(WHOLE, 'console.log("the config is loaded");\n');
  const { code, stderr } = yield* verified(root, ["verify"]);

  expect(code).toBe(FAILED);
  expect(stderr).toContain("the config is loaded");
});

/** @hime5 msch.test.verify-boundary.own-command */
const failsForATaskWithItsOwnCommand = Effect.gen(function* failsForATaskWithItsOwnCommand() {
  const root = yield* repositoryWith(WHOLE, "");
  const { code, stderr } = yield* verified(root, ["lint"]);

  expect(code).toBe(FAILED);
  expect(stderr).toContain("vp run lint");
});

/** @hime5 msch.test.verify-boundary.no-command */
const failsWithoutAnyCommand = Effect.gen(function* failsWithoutAnyCommand() {
  const root = yield* repositoryWith(EMPTY, "");
  const { code, stderr } = yield* verified(root, ["verify"]);

  expect(code).toBe(FAILED);
  expect(stderr).toContain("depends on no task that has a command");
});

/** @hime5 msch.test.verify-boundary.gone-workspace */
const failsForAWorkspaceThatIsGone = Effect.gen(function* failsForAWorkspaceThatIsGone() {
  const root = yield* gitRepositoryWith({
    "package.json": '{"name":"fixture","private":true,"type":"module"}\n',
    "pnpm-workspace.yaml": "packages:\n  - libs/*\n",
    "vite.config.ts": yield* configWith(REMOVING, ""),
    "libs/app/package.json": '{"name":"app","version":"0.0.0","private":true}\n',
    "libs/app/vite.config.ts":
      'export default { run: { tasks: { check: { command: "node -e 0", dependsOn: ["fixture#clean"] } } } };\n',
  });
  const { code, stderr } = yield* verified(root, ["verify"]);

  expect(code).toBe(FAILED);
  expect(stderr).toContain("msch verify: failed libs/app#check");
});

/** @hime5 msch.test.verify-boundary.missing-shard */
const failsForAShardThatDoesNotExist = Effect.gen(function* failsForAShardThatDoesNotExist() {
  const root = yield* repositoryWith(WHOLE, "");
  const unnamed = yield* verified(root, ["verify", "--shards", "2"]);
  const negative = yield* verified(root, ["verify", "--shards", "2", "--shard=-1"]);
  const beyond = yield* verified(root, ["verify", "--shards", "2", "--shard", "2"]);

  expect([unnamed.code, negative.code, beyond.code]).toStrictEqual([FAILED, FAILED, FAILED]);
  expect(unnamed.stderr).toContain("--shard");
  expect(negative.stderr).toContain("--shard");
  expect(beyond.stderr).toContain("--shard");
});

/** @hime5 msch.test.verify-boundary.report */
const Report = Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown));

const reportOf = Effect.fn(function* reportOf(root: string, args: readonly string[]) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const file = path.join(root, "node_modules", "report.json");
  yield* verified(root, ["verify", "--report", file, ...args]);
  const text = yield* fs.readFileString(file);
  return yield* Schema.decodeEffect(Report)(text);
});

/** @hime5 msch.test.verify-boundary.reports-what-did-not-run */
const reportsWhatDidNotRun = Effect.gen(function* reportsWhatDidNotRun() {
  const broken = yield* repositoryWith(BROKEN, "");
  const whole = yield* repositoryWith(WHOLE, "");
  const alone = yield* reportOf(broken, []);
  const shard = yield* reportOf(broken, ["--shards", "2", "--shard", "0"]);
  const passed = yield* reportOf(whole, []);

  expect(alone).toStrictEqual({ notRun: ["types"] });
  expect(shard).toMatchObject({ shard: 0, shards: 2, notRun: ["types"] });
  expect(passed).toStrictEqual({ notRun: [] });
});

/** @hime5 msch.test.verify-boundary.uneven-caches */
const coversEveryTaskWithUnevenCaches = Effect.gen(function* coversEveryTaskWithUnevenCaches() {
  const fresh = yield* cachedRepository;
  const warm = yield* cachedRepository;
  yield* verified(warm, ["verify"]);
  const first = yield* verified(warm, ["verify", "--shards", "2", "--shard", "0"]);
  const second = yield* verified(fresh, ["verify", "--shards", "2", "--shard", "1"]);
  const passed = pipe(
    ["alpha", "bravo", "charlie"],
    Arr.filter((task) =>
      Str.includes(`msch verify: ${task} passed`)(`${first.stdout}${second.stdout}`),
    ),
  );

  expect(passed).toStrictEqual(["alpha", "bravo", "charlie"]);
});

const cacheLocked = Effect.fn(function* cacheLocked(root: string) {
  const locker = yield* ChildProcess.make(
    process.execPath,
    ["--input-type=module", "--eval", LOCKER],
    { cwd: root, extendEnv: true, stdin: "ignore" },
  );
  yield* locker.stdout.pipe(Stream.take(ONE_CHUNK), Stream.runDrain);
  return yield* Effect.cached(locker.kill());
});

/** @hime5 msch.test.verify-boundary.locked-cache */
const passesWhenTheCacheWasLocked = Effect.gen(function* passesWhenTheCacheWasLocked() {
  const root = yield* cachedRepository;
  yield* verified(root, ["verify"]);
  const unlock = yield* cacheLocked(root);
  const verify = yield* startedVerify(root, ["verify"]);
  const unlockedOnNote = verify.stderr.pipe(
    Stream.decodeText(),
    Stream.splitLines,
    Stream.filter(Str.includes(LOCK_FOUND)),
    Stream.tap(() => unlock),
    Stream.runCount,
  );
  const [stdout, notes, code] = yield* Effect.all(
    [textOf(verify.stdout), unlockedOnNote, verify.exitCode],
    { concurrency: "unbounded" },
  );

  expect(notes).toBeGreaterThan(NO_NOTES);
  expect(stdout).not.toContain("failed");
  expect(Number(code)).toBe(PASSED);
}).pipe(Effect.scoped);

layer(Layer.merge(fixtureLayer, nodeServicesLayer))("msch verify", (it) => {
  it.effect("passes when every task passed", () => passesWhenEveryTaskPassed, TIMEOUT);

  it.effect(
    "fails when a task was killed, and names the tasks that waited for it",
    () => failsWhenKilled(KILLED),
    TIMEOUT,
  );

  it.effect(
    "fails when the vp that ran a task was killed, and names the tasks that waited for it",
    () => failsWhenKilled(RUNNER_KILLED),
    TIMEOUT,
  );

  it.effect("fails when vp prints something else than a plan", () => failsWithoutAPlan, TIMEOUT);

  it.effect(
    "fails for a task whose own command it would not run",
    () => failsForATaskWithItsOwnCommand,
    TIMEOUT,
  );

  it.effect("fails for a list of tasks without any command", () => failsWithoutAnyCommand, TIMEOUT);

  it.effect(
    "fails for a planned task whose workspace is gone when its turn comes",
    () => failsForAWorkspaceThatIsGone,
    TIMEOUT,
  );

  it.effect("fails for a shard that does not exist", () => failsForAShardThatDoesNotExist, TIMEOUT);

  it.effect(
    "reports the tasks that did not run because a task before them failed",
    () => reportsWhatDidNotRun,
    TIMEOUT,
  );

  it.effect(
    "runs every task on some shard whatever each machine has in its cache",
    () => coversEveryTaskWithUnevenCaches,
    TIMEOUT,
  );
});

layer(Layer.merge(fixtureLayer, nodeServicesLayer))("msch verify beside another vp", (it) => {
  it.effect(
    "runs a task again when another process held the lock of the task cache",
    () => passesWhenTheCacheWasLocked,
    TIMEOUT,
  );
});
