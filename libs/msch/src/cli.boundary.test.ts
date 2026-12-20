import { layer } from "@effect/vitest";
import { nodeServicesLayer } from "@r_masseater/repo-kit/node-repository-files";
import { fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { waitForSpans } from "@r_masseater/workers-otel/vitest-otlp";
import type { ReceivedSpan } from "@r_masseater/workers-otel/vitest-otlp";
import {
  Array as Arr,
  Effect,
  FileSystem,
  Layer,
  Option,
  Order,
  Path,
  Record as Rec,
  Schema,
  Stream,
  String as Str,
  pipe,
} from "effect";
import { ChildProcess } from "effect/process";
import { expect } from "vite-plus/test";

import { JSON_FLAG } from "#/cli-contract.ts";
import { RENOVATE_PRESET } from "#/config/index.ts";
import { renovatePresetOf } from "#/package/index.ts";

/** @hime5 msch.test.cli.passed */
const PASSED = 0;

/** @hime5 msch.test.cli.failed */
const FAILED = 1;

const encodeJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

/** @hime5 msch.test.cli.fixture-config */
const FIXTURE_CONFIG = "tsconfig.json";

/** @hime5 msch.test.cli.vite-config */
const VITE_CONFIG =
  'import { repositoryConfig } from "@r_masseater/msch/config";\n\nexport default await repositoryConfig({ root: import.meta.dirname });\n';

/** @hime5 msch.test.cli.executable-mode */
const EXECUTABLE_MODE = 0o755;

/** @hime5 msch.test.cli.fixture-files */
const fixtureFiles = Effect.gen(function* fixtureFiles() {
  const manifest = yield* encodeJson({ name: "fixture", private: true, type: "module" });
  const tsconfig = yield* encodeJson({
    compilerOptions: {
      strict: true,
      module: "nodenext",
      moduleResolution: "nodenext",
      target: "esnext",
      noEmit: true,
      skipLibCheck: true,
    },
    include: ["src"],
  });
  const adopter = yield* renovatePresetOf("@r_masseater/vite-plus-adopt", import.meta.url);
  const renovate = yield* encodeJson({
    extends: [RENOVATE_PRESET, ...Option.toArray(adopter)],
  });
  return {
    ".gitignore": "node_modules\n",
    "package.json": manifest,
    [FIXTURE_CONFIG]: tsconfig,
    "renovate.json": renovate,
    "vite.config.ts": VITE_CONFIG,
  };
}).pipe(Effect.orDie);

const installMsch = Effect.fn(function* installMsch(root: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const msch = path.join(import.meta.dirname, "..");
  const link = path.join(root, "node_modules", "@r_masseater/msch");
  const shim = path.join(root, "node_modules", ".bin", "msch");
  yield* Effect.forEach(
    [link, shim],
    (file) => fs.makeDirectory(path.dirname(file), { recursive: true }),
    { concurrency: 1, discard: true },
  );
  yield* fs.symlink(msch, link);
  yield* fs.writeFileString(
    shim,
    `#!/bin/sh\nexec '${process.execPath}' '${path.join(msch, "bin", "msch.ts")}' "$@"\n`,
  );
  yield* fs.chmod(shim, EXECUTABLE_MODE);
});

/** @hime5 msch.test.cli.duplicated-sets */
const DUPLICATED_SETS: Readonly<Record<string, string>> = {
  "src/a.ts": '/** @hime5 fixture.mode */\nexport type Mode = "light" | "dark";\n',
  "src/b.ts": '/** @hime5 fixture.theme */\nexport type Theme = "dark" | "light";\n',
};

/** @hime5 msch.test.cli.clean-source */
const CLEAN_SOURCE: Readonly<Record<string, string>> = {
  "src/a.ts": "/** @hime5 fixture.answer */\nexport type Answer = 42;\n",
};

/** @hime5 msch.test.cli.reported-problems */
const ReportedProblems = Schema.Struct({ rule: Schema.String }).pipe(
  Schema.Array,
  Schema.fromJsonString,
);

const repositoryWith = Effect.fn(function* repositoryWith(
  sources: Readonly<Record<string, string>>,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "msch-cli-" });
  const fixtures = yield* fixtureFiles;
  yield* Effect.forEach(
    Rec.toEntries({ ...fixtures, ...sources }),
    ([name, source]) => {
      const file = path.join(root, name);
      return fs
        .makeDirectory(path.dirname(file), { recursive: true })
        .pipe(Effect.andThen(fs.writeFileString(file, source)));
    },
    { concurrency: 1, discard: true },
  );
  yield* installMsch(root);
  yield* Effect.forEach(
    [
      ["init", "-q"],
      ["add", "-A"],
    ],
    (args) =>
      ChildProcess.make("git", args, { cwd: root, stdin: "ignore" }).pipe(
        Effect.flatMap((handle) => handle.exitCode),
      ),
    { concurrency: 1, discard: true },
  );
  return root;
});

const textOf = <Err, Req>(
  stream: Stream.Stream<Uint8Array, Err, Req>,
): Effect.Effect<string, Err, Req> => stream.pipe(Stream.decodeText(), Stream.mkString);

const scriptIn = Effect.fn(function* scriptIn(
  root: string,
  script: readonly string[],
  args: readonly string[],
) {
  const path = yield* Path.Path;
  const cli = path.join(import.meta.dirname, ...script);
  const handle = yield* ChildProcess.make(process.execPath, [cli, ...args], {
    cwd: root,
    extendEnv: true,
  });
  const [stdout, stderr, status] = yield* Effect.all(
    [textOf(handle.stdout), textOf(handle.stderr), handle.exitCode],
    { concurrency: "unbounded" },
  );
  return { stdout, stderr, status: Number(status) };
});

const mschIn = (root: string, args: readonly string[]): ReturnType<typeof scriptIn> =>
  scriptIn(root, ["..", "bin", "msch.ts"], args);

const recordIn = (root: string, config: string): ReturnType<typeof scriptIn> =>
  scriptIn(root, ["check-concepts", "record-concepts.ts"], [config]);

/** @hime5 msch.test.cli.passes-clean-repository */
const passesARepositoryWithoutProblems = Effect.gen(function* passesARepositoryWithoutProblems() {
  const root = yield* repositoryWith(CLEAN_SOURCE);
  const run = yield* mschIn(root, [JSON_FLAG]);

  expect(run).toStrictEqual({ stdout: "[]", stderr: "", status: PASSED });
});

/** @hime5 msch.test.cli.fails-one-line-per-problem */
const failsWithOneLinePerProblem = Effect.gen(function* failsWithOneLinePerProblem() {
  const root = yield* repositoryWith(DUPLICATED_SETS);
  const run = yield* mschIn(root, []);

  expect(run.status).toBe(FAILED);

  const lines = pipe(Str.trimEnd(run.stdout), Str.split("\n"));
  const flagged = pipe(lines, Arr.map(Str.includes("duplicate-value-set")));

  expect(flagged).toStrictEqual([true, true]);
});

/** @hime5 msch.test.cli.prints-problems-as-json */
const printsProblemsAsJson = Effect.gen(function* printsProblemsAsJson() {
  const root = yield* repositoryWith(DUPLICATED_SETS);
  const run = yield* mschIn(root, [JSON_FLAG]);

  expect(run.status).toBe(PASSED);

  const problems = yield* Schema.decodeEffect(ReportedProblems)(run.stdout);

  expect(
    pipe(
      problems,
      Arr.map((problem) => problem.rule),
    ),
  ).toStrictEqual(["duplicate-value-set", "duplicate-value-set"]);
});

/** @hime5 msch.test.cli.nothing-measured */
const NOTHING_MEASURED = 0;

/** @hime5 msch.test.cli.measured-attributes */
const MEASURED_ATTRIBUTES = [
  "process.memory.rss",
  "msch.compiler.memory.rss",
  "msch.compiler.requests",
] as const;

const isProjectLoad = (span: ReceivedSpan): boolean =>
  span.resource["service.name"] === "msch" && span.name === "loadProject";

/** @hime5 msch.test.cli.traces-memory-per-project */
const tracesMemoryPerProject = Effect.gen(function* tracesMemoryPerProject() {
  const root = yield* repositoryWith(DUPLICATED_SETS);
  yield* recordIn(root, FIXTURE_CONFIG);
  const loads = yield* waitForSpans({ where: isProjectLoad });
  const load = yield* Effect.fromOption(Arr.head(loads));
  const measured = pipe(
    MEASURED_ATTRIBUTES,
    Arr.map((name) => Number(load.attributes[name]) > NOTHING_MEASURED),
  );

  expect(measured).toStrictEqual([true, true, true]);
});

/** @hime5 msch.test.cli.verify-tasks */
const VERIFY_TASKS = ["brief", "lasting"] as const;

/** @hime5 msch.test.cli.verify-config */
const VERIFY_CONFIG = `export default {
  run: {
    cache: false,
    tasks: {
      verify: { command: [], dependsOn: ["brief", "lasting"] },
      brief: { command: "node -e 0" },
      lasting: { command: "node -e 'setTimeout(() => {}, 2500)'" },
    },
  },
};
`;

const isVerifyTask = (span: ReceivedSpan): boolean =>
  span.resource["service.name"] === "msch" && span.name === "launched";

const measuredGate = (span: ReceivedSpan): boolean =>
  Number(span.attributes["msch.verify.wait.duration"]) >= NOTHING_MEASURED &&
  Number(span.attributes["msch.verify.memory.expected"]) > NOTHING_MEASURED;

const peakOf = (spans: readonly ReceivedSpan[], task: string): number =>
  pipe(
    spans,
    Arr.findFirst((span) => span.attributes["msch.verify.task"] === task),
    Option.match({
      onNone: () => NOTHING_MEASURED,
      onSome: (span) => Number(span.attributes["msch.verify.memory.peak"]),
    }),
  );

/** @hime5 msch.test.cli.traces-verify-tasks */
const tracesVerifyTasks = Effect.gen(function* tracesVerifyTasks() {
  const root = yield* repositoryWith({ "vite.config.ts": VERIFY_CONFIG });
  const run = yield* mschIn(root, ["verify", "verify"]);
  const spans = yield* waitForSpans({ where: isVerifyTask, count: VERIFY_TASKS.length });
  const tasks = pipe(
    spans,
    Arr.map((span) => String(span.attributes["msch.verify.task"])),
    Arr.sortBy(Order.String),
  );

  expect(run.status).toBe(PASSED);
  expect(tasks).toStrictEqual([...VERIFY_TASKS]);
  expect(pipe(spans, Arr.map(measuredGate))).toStrictEqual([true, true]);
  expect(peakOf(spans, "lasting")).toBeGreaterThan(NOTHING_MEASURED);
});

/** @hime5 msch.test.cli.timeout */
const CLI_TIMEOUT = 120_000;

layer(Layer.merge(fixtureLayer, nodeServicesLayer))("msch CLI", (it) => {
  it.effect(
    "passes a repository without problems",
    () => passesARepositoryWithoutProblems,
    CLI_TIMEOUT,
  );

  it.effect("fails with one line per problem", () => failsWithOneLinePerProblem, CLI_TIMEOUT);

  it.effect("prints the problems as JSON", () => printsProblemsAsJson, CLI_TIMEOUT);

  it.effect(
    "traces the memory of itself and the compiler per project",
    () => tracesMemoryPerProject,
    CLI_TIMEOUT,
  );

  it.effect(
    "traces how long each verify task waited and the memory it was expected to use and used",
    () => tracesVerifyTasks,
    CLI_TIMEOUT,
  );
});
