import { layer as nodeServicesLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Effect, Layer, Path, Stream, String as Str } from "effect";
import { ChildProcess } from "effect/process";
import { expect } from "vite-plus/test";

/** @hime5 msch.test.verify-locked-cache.timeout */
const TIMEOUT = 120_000;

/** @hime5 msch.test.verify-locked-cache.passed */
const PASSED = 0;

/** @hime5 msch.test.verify-locked-cache.one-chunk */
const ONE_CHUNK = 1;

/** @hime5 msch.test.verify-locked-cache.no-notes */
const NO_NOTES = 0;

/** @hime5 msch.test.verify-locked-cache.lock-found */
const LOCK_FOUND = "found the task cache of vp locked";

/** @hime5 msch.test.verify-locked-cache.files */
const FILES = {
  "package.json": '{"name":"verify-fixture","private":true,"type":"module"}\n',
  "vite.config.ts": `export default {
  run: {
    cache: { tasks: true },
    tasks: { lint: { command: "node -e 0" }, verify: { command: [], dependsOn: ["lint"] } },
  },
};
`,
};

/** @hime5 msch.test.verify-locked-cache.locker */
const LOCKER = `
import { globSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
const [file] = globSync("node_modules/.vite/task-cache/*/cache.db");
const db = new DatabaseSync(file);
db.exec("BEGIN IMMEDIATE");
console.log("locked");
setInterval(() => {}, 1000);
`;

const startedVerify = Effect.fn(function* startedVerify(root: string) {
  const path = yield* Path.Path;
  const cli = path.join(import.meta.dirname, "..", "..", "..", "bin", "msch.ts");
  return yield* ChildProcess.make(process.execPath, [cli, "verify", "verify"], {
    cwd: root,
    extendEnv: true,
    env: { VP_REMOTE_CACHE: "off" },
    stdin: "ignore",
    stdout: "ignore",
  });
});

const notesOf = <Failure>(
  stderr: Stream.Stream<Uint8Array, Failure>,
): Stream.Stream<string, Failure> =>
  stderr.pipe(Stream.decodeText(), Stream.splitLines, Stream.filter(Str.includes(LOCK_FOUND)));

const cacheLocked = Effect.fn(function* cacheLocked(root: string) {
  const locker = yield* ChildProcess.make(
    process.execPath,
    ["--input-type=module", "--eval", LOCKER],
    { cwd: root, extendEnv: true, stdin: "ignore" },
  );
  const held = yield* locker.stdout.pipe(
    Stream.decodeText(),
    Stream.take(ONE_CHUNK),
    Stream.mkString,
  );

  expect(held).toBe("locked\n");

  return yield* Effect.cached(locker.kill());
});

/** @hime5 msch.test.verify-locked-cache.passes */
const passesWhenTheCacheWasLocked = Effect.gen(function* passesWhenTheCacheWasLocked() {
  const root = yield* gitRepositoryWith(FILES);
  const first = yield* startedVerify(root);
  yield* first.stderr.pipe(Stream.runDrain);
  const unlock = yield* cacheLocked(root);
  const second = yield* startedVerify(root);
  const notes = yield* notesOf(second.stderr).pipe(
    Stream.tap(() => unlock),
    Stream.runCount,
  );

  const code = yield* second.exitCode;

  expect(notes).toBeGreaterThan(NO_NOTES);
  expect(Number(code)).toBe(PASSED);
}).pipe(Effect.scoped);

layer(Layer.merge(fixtureLayer, nodeServicesLayer))("msch verify beside another vp", (it) => {
  it.effect(
    "runs a task again when another process held the lock of the task cache",
    () => passesWhenTheCacheWasLocked,
    TIMEOUT,
  );
});
