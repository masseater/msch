import { layer as nodeServicesLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { waitForSpans } from "@r_masseater/masseater-utils/vitest-otlp";
import type { ReceivedSpan } from "@r_masseater/masseater-utils/vitest-otlp";
import {
  Array as Arr,
  Effect,
  FileSystem,
  Path,
  Record as Rec,
  Schema,
  Stream,
  String as Str,
  pipe,
} from "effect";
import { ChildProcess } from "effect/process";
import { expect } from "vite-plus/test";

import marketplace from "#/shared/config/masseater-marketplace.json" with { type: "json" };
import { JSON_FLAG } from "#/shared/lib/cli-contract.ts";

const PASSED = 0;
const FAILED = 1;

const encodeJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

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
  const settings = yield* encodeJson({
    extraKnownMarketplaces: {
      [marketplace.name]: { source: { source: "github", repo: "masseater/masseater.dev" } },
    },
    enabledPlugins: pipe(
      marketplace.plugins,
      Arr.map(({ name }): readonly [string, boolean] => [`${name}@${marketplace.name}`, true]),
      Rec.fromEntries,
    ),
  });
  return {
    "package.json": manifest,
    "tsconfig.json": tsconfig,
    ".claude/settings.json": settings,
  };
}).pipe(Effect.orDie);

const DUPLICATED_SETS: Readonly<Record<string, string>> = {
  "src/a.ts": 'export type Mode = "light" | "dark";\n',
  "src/b.ts": 'export const MODES = ["dark", "light"] as const;\n',
};

const CLEAN_SOURCE: Readonly<Record<string, string>> = {
  "src/a.ts": "export const answer = 42;\n",
};

const ReportedProblems = Schema.Struct({ rule: Schema.String }).pipe(
  Schema.Array,
  Schema.fromJsonString,
);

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

const textOf = <Err, Req>(
  stream: Stream.Stream<Uint8Array, Err, Req>,
): Effect.Effect<string, Err, Req> => stream.pipe(Stream.decodeText(), Stream.mkString);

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

const mschIn = (root: string, args: readonly string[]): ReturnType<typeof binIn> =>
  binIn(root, "msch", args);

const passesARepositoryWithoutProblems = Effect.gen(function* passesARepositoryWithoutProblems() {
  const root = yield* repositoryWith(CLEAN_SOURCE);
  const run = yield* mschIn(root, []);
  expect(run).toStrictEqual({ stdout: "", stderr: "", status: PASSED });
});

const failsWithOneLinePerProblem = Effect.gen(function* failsWithOneLinePerProblem() {
  const root = yield* repositoryWith(DUPLICATED_SETS);
  const run = yield* mschIn(root, []);
  expect(run.status).toBe(FAILED);
  expect(run.stderr).toBe("");
  const lines = pipe(Str.trimEnd(run.stdout), Str.split("\n"));
  const flagged = pipe(lines, Arr.map(Str.includes("duplicate-value-set")));
  expect(flagged).toStrictEqual([true, true]);
});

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

const NOTHING_MEASURED = 0;
const MEASURED_ATTRIBUTES = [
  "process.memory.rss",
  "msch.compiler.memory.rss",
  "msch.compiler.requests",
] as const;

const isProjectLoad = (span: ReceivedSpan): boolean =>
  span.resource["service.name"] === "msch" && span.name === "loadProject";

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

const WAKE_OUTCOME = /nothing to tell|Asked/u;

const wakesNothingWhenAskedForHelp = Effect.gen(function* wakesNothingWhenAskedForHelp() {
  const root = yield* repositoryWith(CLEAN_SOURCE);
  const help = yield* binIn(root, "msch-wake", ["--help"]);
  const unknown = yield* binIn(root, "msch-wake", ["--compat-unknown-flag"]);
  expect([help.status, unknown.status]).toStrictEqual([PASSED, FAILED]);
  expect(help.stdout).toContain("msch-wake [flags]");
  expect(pipe([help.stdout, unknown.stdout], Arr.join(""))).not.toMatch(WAKE_OUTCOME);
});

const CLI_TIMEOUT = 120_000;

layer(nodeServicesLayer)("msch CLI", (it) => {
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

layer(nodeServicesLayer)("msch-wake CLI", (it) => {
  it.effect(
    "prints the help and tells the broker nothing for --help or a flag it does not know",
    () => wakesNothingWhenAskedForHelp,
    CLI_TIMEOUT,
  );
});
