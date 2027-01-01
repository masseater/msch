import { layer as nodeServicesLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { INSTALLED_LOCK_FILE, ENTRIES_DIRECTORY } from "@r_masseater/msch-vocabulary";
import { collectIgnoredDirectories } from "@r_masseater/msch-workspace/ignored-directories";
import {
  FixtureFiles,
  directoryWith,
  fixtureLayer,
} from "@r_masseater/repo-kit/repository-fixtures";
import {
  Array as Arr,
  Effect,
  FileSystem,
  Layer,
  Option,
  Order,
  Record as Rec,
  Schema,
  String as Str,
  Struct,
  pipe,
} from "effect";
import { ChildProcess } from "effect/process";
import { expect } from "vite-plus/test";

import { tasksOf } from "./repository-tasks.ts";

type IgnoredDirectory = Effect.Success<ReturnType<typeof collectIgnoredDirectories>>[number];

/** @hime5 msch.test.cached-tasks.timeout */
const TIMEOUT = 120_000;

/** @hime5 msch.test.cached-tasks.executable-mode */
const EXECUTABLE_MODE = 0o755;

/** @hime5 msch.test.cached-tasks.package-json */
const PACKAGE_JSON = '{"name":"fixture","private":true,"type":"module"}\n';

/** @hime5 msch.test.cached-tasks.checks */
const CHECKS = ["msch", "history", "entries"] as const;

const checksWith = (
  ignoredDirectories: readonly IgnoredDirectory[],
): Partial<ReturnType<typeof tasksOf>> =>
  Struct.pick(
    tasksOf({
      workspace: {
        lint: {
          overrides: [],
          oracles: [],
          publicEntries: [],
          deployEntries: [],
          siteEntries: [],
          launchedEntries: [],
          alchemyRuntimeClasses: [],
          mods: [],
        },
        members: [],
        plugins: [],
        packagedPlugins: [],
        crates: [],
        ignoredDirectories,
        testProjects: [],
        tasks: { verify: [], test: [], native: [] },
        devDependencies: {},
        dependencies: {},
        indexSkill: Option.none(),
        fallow: [],
      },
      added: [],
      usage: Option.none(),
      cargo: Option.none(),
      units: [],
      compat: { workspaces: [], inCi: false },
      treeShaking: [],
      workflows: false,
      rootTests: true,
      manifests: Option.none(),
    }),
    [...CHECKS, "test"],
  );

const encodeJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

const writeConfig = Effect.fn(function* writeConfig(root: string) {
  const fixtures = yield* FixtureFiles;
  const ignored = yield* collectIgnoredDirectories(root);
  const checks = checksWith(ignored);
  const json = yield* encodeJson({
    run: {
      cache: { tasks: true },
      tasks: { ...checks, verify: { command: [], dependsOn: CHECKS } },
    },
  });
  yield* fixtures.writeFile(`${root}/vite.config.ts`, `export default ${json};\n`);
});

const writeProgram = Effect.fn(function* writeProgram(file: string, script: string) {
  const fs = yield* FileSystem.FileSystem;
  const fixtures = yield* FixtureFiles;
  yield* fixtures.writeFile(file, `#!/bin/sh\n${script}\n`);
  yield* fs.chmod(file, EXECUTABLE_MODE);
});

const repositoryWith = Effect.fn(function* repositoryWith(
  script: string,
  files: Readonly<Record<string, string>> = {},
) {
  const fixtures = yield* FixtureFiles;
  const root = yield* directoryWith({ "package.json": PACKAGE_JSON, ...files });
  yield* fixtures.commitAll(root);
  yield* writeConfig(root);
  yield* writeProgram(`${root}/node_modules/.bin/msch`, script);
  return root;
});

const runSince = Effect.fn(function* runSince(root: string, base: string, task: string) {
  const handle = yield* ChildProcess.make("vp", ["run", task], {
    cwd: root,
    extendEnv: true,
    env: { VPA_BASE: base, VP_REMOTE_CACHE: "off" },
    stdin: "ignore",
    stdout: "ignore",
    stderr: "ignore",
  });
  return yield* handle.exitCode;
}, Effect.scoped);

const verifySince = (root: string, base: string): ReturnType<typeof runSince> =>
  runSince(root, base, "verify");

const callsIn = Effect.fn(function* callsIn(log: string) {
  const fs = yield* FileSystem.FileSystem;
  const text = yield* fs.readFileString(log);
  return Arr.sort(pipe(Str.split(text, "\n"), Arr.filter(Str.isNonEmpty)), Order.String);
});

/** @hime5 msch.test.cached-tasks.log */
const emptyLog = Effect.gen(function* emptyLog() {
  const fixtures = yield* FixtureFiles;
  const directory = yield* fixtures.makeTempDirectory;
  return `${directory}/calls.log`;
});

/** @hime5 msch.test.cached-tasks.history-runs-for-every-base */
const historyRunsForEveryBase = Effect.gen(function* historyRunsForEveryBase() {
  const log = yield* emptyLog;
  const root = yield* repositoryWith(
    `echo "msch $* compared with \${VPA_BASE:-nothing}" >> '${log}'`,
  );
  yield* verifySince(root, "first");
  yield* verifySince(root, "second");
  const calls = yield* callsIn(log);

  expect(calls).toStrictEqual([
    "msch --no-history compared with nothing",
    "msch task entries compared with nothing",
    "msch task history compared with first",
    "msch task history compared with second",
  ]);
});

const verifyAfterWriting = Effect.fn(function* verifyAfterWriting(
  root: string,
  files: Readonly<Record<string, string>>,
) {
  const fixtures = yield* FixtureFiles;
  yield* Effect.forEach(
    Rec.toEntries(files),
    ([file, text]) => fixtures.writeFile(`${root}/${file}`, text),
    { concurrency: 1, discard: true },
  );
  return yield* verifySince(root, "main");
});

/** @hime5 msch.test.cached-tasks.reads-ignored-files */
const runsAgainForAnIgnoredFileThatItRead = Effect.gen(
  function* runsAgainForAnIgnoredFileThatItRead() {
    const log = yield* emptyLog;
    const root = yield* repositoryWith(
      `[ "$1" != --no-history ] || echo "read $(cat generated/read.txt)" >> '${log}'`,
      { ".gitignore": "generated/\nbuilt/\n" },
    );
    yield* verifyAfterWriting(root, { "generated/read.txt": "first" });
    yield* verifyAfterWriting(root, { "generated/new.txt": "other", "built/new.txt": "other" });
    yield* verifyAfterWriting(root, { "generated/read.txt": "second" });
    const calls = yield* callsIn(log);

    expect(calls).toStrictEqual(["read first", "read second"]);
  },
);

/** @hime5 msch.test.cached-tasks.installed-packages */
const runsAgainForOtherInstalledPackages = Effect.gen(
  function* runsAgainForOtherInstalledPackages() {
    const log = yield* emptyLog;
    const root = yield* repositoryWith(`[ "$1" != --no-history ] || echo "msch $*" >> '${log}'`);
    yield* verifyAfterWriting(root, { [INSTALLED_LOCK_FILE]: "first" });
    yield* verifyAfterWriting(root, {});
    yield* verifyAfterWriting(root, { [INSTALLED_LOCK_FILE]: "second" });
    const calls = yield* callsIn(log);

    expect(calls).toStrictEqual(["msch --no-history", "msch --no-history"]);
  },
);

/** @hime5 msch.test.cached-tasks.changed-run-mark */
const CHANGED_RUN_MARK = "node_modules/.msch/changed-run";

/** @hime5 msch.test.cached-tasks.ignoring-packages */
const IGNORING_PACKAGES = ["node_modules", "node_modules/", "/node_modules/", "**/node_modules/"];

const testsAfterChangesOf = Effect.fn(function* testsAfterChangesOf(line: string) {
  const fixtures = yield* FixtureFiles;
  const log = yield* emptyLog;
  const root = yield* repositoryWith(`echo "msch $*" >> '${log}'`, { ".gitignore": `${line}\n` });
  const runWith = Effect.fn(function* runWith(file: string, texts: readonly string[]) {
    yield* Effect.forEach(
      texts,
      (text) =>
        fixtures
          .writeFile(`${root}/${file}`, text)
          .pipe(Effect.andThen(() => runSince(root, "main", "test"))),
      { concurrency: 1, discard: true },
    );
  });
  yield* runWith(INSTALLED_LOCK_FILE, ["first"]);
  yield* runWith(CHANGED_RUN_MARK, ["first", "first", "second"]);
  yield* runWith(INSTALLED_LOCK_FILE, ["second"]);
  const calls = yield* callsIn(log);
  return calls.length;
});

/** @hime5 msch.test.cached-tasks.runs-of-changes */
const RUNS_OF_CHANGES = 4;

/** @hime5 msch.test.cached-tasks.tests-in-every-repository */
const testsInEveryRepository = Effect.gen(function* testsInEveryRepository() {
  const runs = yield* Effect.forEach(IGNORING_PACKAGES, testsAfterChangesOf, { concurrency: 1 });

  expect(runs).toStrictEqual(Arr.replicate(RUNS_OF_CHANGES, IGNORING_PACKAGES.length));
});

/** @hime5 msch.test.cached-tasks.source */
const SOURCE = "source.txt";

/** @hime5 msch.test.cached-tasks.record */
const RECORD = `${ENTRIES_DIRECTORY}/entries`;

const judgingByEntries = (log: string): string =>
  Arr.join(
    [
      'case "$*" in',
      `"task entries") sleep 1; mkdir -p ${ENTRIES_DIRECTORY}; cp ${SOURCE} ${RECORD};;`,
      `--no-history) echo "judged by $(cat ${RECORD})" >> '${log}';;`,
      "esac",
    ],
    "\n",
  );

/** @hime5 msch.test.cached-tasks.judges-by-the-current-entries */
const judgesByTheCurrentEntries = Effect.gen(function* judgesByTheCurrentEntries() {
  const log = yield* emptyLog;
  const root = yield* repositoryWith(judgingByEntries(log));
  yield* verifyAfterWriting(root, { [SOURCE]: "first" });
  yield* verifyAfterWriting(root, { [SOURCE]: "second" });
  yield* verifyAfterWriting(root, {});
  const calls = yield* callsIn(log);

  expect(calls).toStrictEqual(["judged by first", "judged by second"]);
});

/** @hime5 msch.test.cached-tasks.subject */
const SUBJECT =
  "cached tasks, started outside every other cached task because Vite Task remembers no run inside one,";

layer(Layer.mergeAll(fixtureLayer, nodeServicesLayer))(SUBJECT, (it) => {
  it.effect(
    "judge by the entries of the current files, not by those recorded before",
    () => judgesByTheCurrentEntries,
    TIMEOUT,
  );

  it.effect(
    "leave the comparison with the base to a task that runs every time",
    () => historyRunsForEveryBase,
    TIMEOUT,
  );

  it.effect(
    "run again when a file that they read in an ignored directory changes, and not for the others",
    () => runsAgainForAnIgnoredFileThatItRead,
    TIMEOUT,
  );

  it.effect(
    "test again after an install and after a run of msch changed, however .gitignore names node_modules",
    () => testsInEveryRepository,
    TIMEOUT,
  );

  it.effect(
    "run again after an install that changed the installed packages",
    () => runsAgainForOtherInstalledPackages,
    TIMEOUT,
  );
});
