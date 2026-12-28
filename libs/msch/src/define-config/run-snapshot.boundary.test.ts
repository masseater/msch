import { layer } from "@effect/vitest";
import { SELF_NAME } from "@r_masseater/msch-vocabulary";
import { nodeServicesLayer } from "@r_masseater/repo-kit/node-repository-files";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import {
  FixtureFiles,
  fixtureLayer,
  gitRepositoryWith,
} from "@r_masseater/repo-kit/repository-fixtures";
import { Config, Effect, FileSystem, Layer, Option, Record as Rec, Stream, pipe } from "effect";
import { ChildProcess } from "effect/process";
import { expect } from "vite-plus/test";

import { savedRun, savingRun, snapshotEnv } from "./run-snapshot.ts";
import type { RunConfig } from "./run-snapshot.ts";

/** @hime5 msch.test.run-snapshot.passed */
const PASSED = 0;

/** @hime5 msch.test.run-snapshot.timeout */
const TIMEOUT = 60_000;

/** @hime5 msch.test.run-snapshot.executable-mode */
const EXECUTABLE_MODE = 0o755;

/** @hime5 msch.test.run-snapshot.marker-task */
const MARKER_TASK = "from-snapshot";

/** @hime5 msch.test.run-snapshot.derived */
const DERIVED = "derived";

/** @hime5 msch.test.run-snapshot.fixture */
const FIXTURE: Readonly<Record<string, string>> = {
  ".gitignore": "node_modules\n",
  "package.json": '{"name":"run-snapshot-fixture","private":true,"type":"module"}\n',
  "vite.config.ts": `import { defineConfig } from "${SELF_NAME}";

export default await defineConfig();
`,
  "print-source.ts": `import config from "./vite.config.ts";

console.log(Object.hasOwn(config.run?.tasks ?? {}, "${MARKER_TASK}") ? "snapshot" : "${DERIVED}");
`,
};

/** @hime5 msch.test.run-snapshot.marker-run */
const MARKER_RUN: RunConfig = {
  tasks: { [MARKER_TASK]: { command: "node print-source.ts", cache: false } },
};

const textOf = <Failure>(
  stream: Stream.Stream<Uint8Array, Failure>,
): Effect.Effect<string, Failure> => stream.pipe(Stream.decodeText(), Stream.mkString);

const writeShim = Effect.fn(function* writeShim(shim: string, script: string) {
  const fs = yield* FileSystem.FileSystem;
  const files = yield* RepositoryFiles;
  yield* fs.makeDirectory(files.dirname(shim), { recursive: true });
  yield* fs.writeFileString(shim, `#!/bin/sh\nexec '${process.execPath}' '${script}' "$@"\n`);
  yield* fs.chmod(shim, EXECUTABLE_MODE);
});

const linkedRepository = Effect.fn(function* linkedRepository() {
  const fixtures = yield* FixtureFiles;
  const files = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith(FIXTURE);
  const msch = files.join(import.meta.dirname, "..", "..");
  yield* fixtures.symlink(msch, files.join(root, "node_modules", SELF_NAME));
  yield* writeShim(
    files.join(root, "node_modules", ".bin", "msch"),
    files.join(msch, "bin", "msch.ts"),
  );
  return root;
});

const vpRun = Effect.fn(function* vpRun(root: string, snapshot: string, args: readonly string[]) {
  const files = yield* RepositoryFiles;
  const path = yield* Config.String("PATH");
  const home = yield* Config.String("HOME");
  const vp = files.join(import.meta.dirname, "..", "..", "node_modules", ".bin", "vp");
  const handle = yield* ChildProcess.make(vp, ["run", ...args], {
    cwd: root,
    env: { PATH: path, HOME: home, ...snapshotEnv(snapshot) },
    stdin: "ignore",
  });
  const [stdout, stderr, status] = yield* Effect.all(
    [textOf(handle.stdout), textOf(handle.stderr), handle.exitCode],
    { concurrency: "unbounded" },
  );
  return { stdout, stderr, status: Number(status) };
}, Effect.scoped);

/** @hime5 msch.test.run-snapshot.reads-saved-run */
const resolverReadsSavedRun = Effect.gen(function* resolverReadsSavedRun() {
  const fs = yield* FileSystem.FileSystem;
  const root = yield* linkedRepository();
  const snapshot = yield* fs.makeTempDirectoryScoped({ prefix: "msch-run-snapshot-" });
  yield* savingRun(snapshot, root, MARKER_RUN);
  const run = yield* vpRun(root, snapshot, [MARKER_TASK]);

  expect(run.status, run.stderr).toBe(PASSED);
  expect(run.stdout).toContain(DERIVED);
}).pipe(Effect.scoped);

/** @hime5 msch.test.run-snapshot.saves-derived-run */
const resolverSavesDerivedRun = Effect.gen(function* resolverSavesDerivedRun() {
  const fs = yield* FileSystem.FileSystem;
  const root = yield* linkedRepository();
  const snapshot = yield* fs.makeTempDirectoryScoped({ prefix: "msch-run-snapshot-" });
  const run = yield* vpRun(root, snapshot, ["--dry-run", "--json", "verify"]);
  const saved = yield* savedRun(snapshot, root);
  const hasVerify = pipe(
    saved,
    Option.flatMap((value) => Option.fromNullishOr(value.tasks)),
    Option.exists(Rec.has("verify")),
  );

  expect(run.status, run.stderr).toBe(PASSED);
  expect(hasVerify).toBe(true);
}).pipe(Effect.scoped);

layer(Layer.merge(fixtureLayer, nodeServicesLayer))("run settings shared by msch verify", (it) => {
  it.effect(
    "lets the resolver of vp run read the saved run settings while its tasks derive their own",
    () => resolverReadsSavedRun,
    TIMEOUT,
  );

  it.effect(
    "saves the run settings that the resolver of vp run derives when none are saved",
    () => resolverSavesDerivedRun,
    TIMEOUT,
  );
});
