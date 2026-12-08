import { layer } from "@effect/vitest";
import { nodeServicesLayer } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { waitForSpans } from "@r_masseater/workers-otel/vitest-otlp";
import type { ReceivedSpan } from "@r_masseater/workers-otel/vitest-otlp";
import {
  Array as Arr,
  Effect,
  FileSystem,
  Layer,
  Option,
  Path,
  Record as Rec,
  Schema,
  Stream,
  String as Str,
  pipe,
} from "effect";
import { ChildProcess } from "effect/process";
import { expect } from "vite-plus/test";

import { RENOVATE_PRESET } from "#/shared/config/index.ts";
import { JSON_FLAG } from "#/shared/lib/cli-contract.ts";
import { renovatePresetOf } from "#/shared/package/index.ts";

/**
 * Exit status of a run that found nothing or printed problems as JSON.
 * @hime5 msch.test.cli.passed
 */
const PASSED = 0;

/**
 * Exit status of a run that printed problems as text.
 * @hime5 msch.test.cli.failed
 */
const FAILED = 1;

/** Writes fixture config objects as JSON text. */
const encodeJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

/**
 * Minimal package.json, tsconfig and renovate config every fixture repository starts with.
 * @hime5 msch.test.cli.fixture-files
 */
const fixtureFiles = Effect.gen(function* fixtureFiles() {
  const manifest = yield* encodeJson({ name: "fixture", private: true });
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
    "package.json": manifest,
    "tsconfig.json": tsconfig,
    "renovate.json": renovate,
  };
}).pipe(Effect.orDie);

/**
 * Two sources declaring the same set of string literals, which msch reports twice.
 * @hime5 msch.test.cli.duplicated-sets
 */
const DUPLICATED_SETS: Readonly<Record<string, string>> = {
  "src/a.ts": 'export type Mode = "light" | "dark";\n',
  "src/b.ts": 'export type Theme = "dark" | "light";\n',
};

/**
 * A source with nothing for msch to report.
 * @hime5 msch.test.cli.clean-source
 */
const CLEAN_SOURCE: Readonly<Record<string, string>> = {
  "src/a.ts": "export type Answer = 42;\n",
};

/** Shape of the JSON problem list, read only for each rule name. */
const ReportedProblems = Schema.Struct({ rule: Schema.String }).pipe(
  Schema.Array,
  Schema.fromJsonString,
);

/** Creates a temporary git repository holding the fixture files and the given sources. */
const repositoryWith = Effect.fn("repositoryWith")(function* repositoryWith(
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

/** Collects a byte stream from a child process into text. */
const textOf = <Err, Req>(
  stream: Stream.Stream<Uint8Array, Err, Req>,
): Effect.Effect<string, Err, Req> => stream.pipe(Stream.decodeText(), Stream.mkString);

/** Runs a bin script of this package in a repository and captures its output and status. */
const binIn = Effect.fn("binIn")(function* binIn(
  root: string,
  bin: string,
  args: readonly string[],
) {
  const path = yield* Path.Path;
  const cli = path.join(import.meta.dirname, "..", "..", "bin", `${bin}.ts`);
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

/** Runs the msch bin in a repository. */
const mschIn = (root: string, args: readonly string[]): ReturnType<typeof binIn> =>
  binIn(root, "msch", args);

/**
 * Checks that a clean repository exits successfully with no output.
 * @hime5 msch.test.cli.passes-clean-repository
 */
const passesARepositoryWithoutProblems = Effect.gen(function* passesARepositoryWithoutProblems() {
  const root = yield* repositoryWith(CLEAN_SOURCE);
  const run = yield* mschIn(root, []);

  expect(run).toStrictEqual({ stdout: "", stderr: "", status: PASSED });
});

/**
 * Checks that each duplicated value set is printed on its own line and the run fails.
 * @hime5 msch.test.cli.fails-one-line-per-problem
 */
const failsWithOneLinePerProblem = Effect.gen(function* failsWithOneLinePerProblem() {
  const root = yield* repositoryWith(DUPLICATED_SETS);
  const run = yield* mschIn(root, []);

  expect(run.status).toBe(FAILED);
  expect(run.stderr).toBe("");

  const lines = pipe(Str.trimEnd(run.stdout), Str.split("\n"));
  const flagged = pipe(lines, Arr.map(Str.includes("duplicate-value-set")));

  expect(flagged).toStrictEqual([true, true]);
});

/**
 * Checks that the JSON flag prints the problems as JSON and still exits successfully.
 * @hime5 msch.test.cli.prints-problems-as-json
 */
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

/**
 * Value a memory attribute must exceed to count as measured.
 * @hime5 msch.test.cli.nothing-measured
 */
const NOTHING_MEASURED = 0;

/**
 * Memory and request attributes the project load span must carry.
 * @hime5 msch.test.cli.measured-attributes
 */
const MEASURED_ATTRIBUTES = [
  "process.memory.rss",
  "msch.compiler.memory.rss",
  "msch.compiler.requests",
] as const;

/** Recognizes the span msch records when it loads a TypeScript project. */
const isProjectLoad = (span: ReceivedSpan): boolean =>
  span.resource["service.name"] === "msch" && span.name === "loadProject";

/**
 * Checks that the project load span records process memory, compiler memory and compiler requests.
 * @hime5 msch.test.cli.traces-memory-per-project
 */
const tracesMemoryPerProject = Effect.gen(function* tracesMemoryPerProject() {
  const root = yield* repositoryWith(DUPLICATED_SETS);
  yield* mschIn(root, [JSON_FLAG]);
  const loads = yield* waitForSpans({ where: isProjectLoad });
  const load = yield* Effect.fromOption(Arr.head(loads));
  const measured = pipe(
    MEASURED_ATTRIBUTES,
    Arr.map((name) => Number(load.attributes[name]) > NOTHING_MEASURED),
  );

  expect(measured).toStrictEqual([true, true, true]);
});

/**
 * Time allowed per case, since each spawns msch on a fresh repository.
 * @hime5 msch.test.cli.timeout
 */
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
});
