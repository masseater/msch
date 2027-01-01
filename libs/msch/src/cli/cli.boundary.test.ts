import { layer } from "@effect/vitest";
import { RENOVATE_PRESET } from "@r_masseater/msch-vocabulary";
import { nodeServicesLayer } from "@r_masseater/repo-kit/node-repository-files";
import { fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { waitForSpans } from "@r_masseater/workers-otel/vitest-otlp";
import type { receivedSpans } from "@r_masseater/workers-otel/vitest-otlp";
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

type ReceivedSpan = Effect.Success<typeof receivedSpans>[number];

/** @hime5 msch.test.cli.passed */
const PASSED = 0;

/** @hime5 msch.test.cli.failed */
const FAILED = 1;

const encodeJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

/** @hime5 msch.test.cli.fixture-config */
const FIXTURE_CONFIG = "tsconfig.json";

/** @hime5 msch.test.cli.vite-config */
const VITE_CONFIG =
  'import { defineConfig } from "@r_masseater/msch";\n\nexport default defineConfig();\n';

/** @hime5 msch.test.cli.executable-mode */
const EXECUTABLE_MODE = 0o755;

/** @hime5 msch.test.cli.fixture-files */
const fixtureFiles = Effect.gen(function* fixtureFiles() {
  const manifest = yield* encodeJson({
    name: "fixture",
    private: true,
    type: "module",
    scripts: { prepare: "vp config && msch --prepare" },
  });
  const tsconfig = yield* encodeJson({
    extends: "@r_masseater/msch/tsconfig",
    compilerOptions: { types: [] },
    include: ["libs/fixture/src"],
  });
  const renovate = yield* encodeJson({ extends: [RENOVATE_PRESET] });
  return {
    ".gitignore": "node_modules\n",
    "package.json": manifest,
    [FIXTURE_CONFIG]: tsconfig,
    "renovate.json": renovate,
    "vite.config.ts": VITE_CONFIG,
  };
}).pipe(Effect.orDie);

/** @hime5 msch.test.cli.linked-packages */
const LINKED_PACKAGES = ["vite-plus", "typescript"];

/** @hime5 msch.test.cli.linked-tools */
const LINKED_TOOLS = ["otelcol", "weaver"];

const linkPackages = Effect.fn(function* linkPackages(root: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const modules = path.join(root, "node_modules");
  const msch = path.join(import.meta.dirname, "..", "..");
  const linked = path.join(modules, "@r_masseater/msch");
  yield* fs.makeDirectory(path.dirname(linked), { recursive: true });
  yield* fs.symlink(msch, linked);
  yield* Effect.forEach(
    LINKED_PACKAGES,
    (name) => fs.symlink(path.join(msch, "../../node_modules", name), path.join(modules, name)),
    { concurrency: 1, discard: true },
  );
});

const installMsch = Effect.fn(function* installMsch(root: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const msch = path.join(import.meta.dirname, "..", "..");
  const shim = path.join(root, "node_modules", ".bin", "msch");
  yield* fs.makeDirectory(path.dirname(shim), { recursive: true });
  yield* linkPackages(root);
  yield* fs.writeFileString(
    shim,
    `#!/bin/sh\nexec '${process.execPath}' '${path.join(msch, "bin", "msch.ts")}' "$@"\n`,
  );
  yield* fs.chmod(shim, EXECUTABLE_MODE);
  yield* Effect.forEach(
    LINKED_TOOLS,
    (name) =>
      fs
        .readLink(path.join(msch, "../../node_modules/.bin", name))
        .pipe(Effect.flatMap((tool) => fs.symlink(tool, path.join(path.dirname(shim), name)))),
    { concurrency: 1, discard: true },
  );
});

/** @hime5 msch.test.cli.commented-sources */
const COMMENTED_SOURCES: Readonly<Record<string, string>> = {
  "libs/fixture/src/a.ts": "// says what the code says\nexport {};\n",
  "libs/fixture/src/b.ts": "// says it again\nexport {};\n",
};

/** @hime5 msch.test.cli.clean-source */
const CLEAN_SOURCE: Readonly<Record<string, string>> = {
  "libs/fixture/src/a.ts": "/** @hime5 fixture.answer */\nexport type Answer = 42;\n",
};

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

const runIn = Effect.fn(function* runIn(
  root: string,
  [program, ...args]: Arr.NonEmptyReadonlyArray<string>,
  env: Readonly<Record<string, string>> = {},
) {
  const handle = yield* ChildProcess.make(program, args, { cwd: root, env, extendEnv: true });
  const [stdout, stderr, status] = yield* Effect.all(
    [textOf(handle.stdout), textOf(handle.stderr), handle.exitCode],
    { concurrency: "unbounded" },
  );
  return { stdout, stderr, status: Number(status) };
});

const mschIn = Effect.fn(function* mschIn(
  root: string,
  args: readonly string[],
  env: Readonly<Record<string, string>> = {},
) {
  const path = yield* Path.Path;
  const cli = path.join(import.meta.dirname, "..", "..", "bin", "msch.ts");
  return yield* runIn(root, [process.execPath, cli, ...args], env);
});

/** @hime5 msch.test.cli.no-finding */
const NO_FINDING = "指摘は無い";

/** @hime5 msch.test.cli.passes-clean-repository */
const passesARepositoryWithoutProblems = Effect.gen(function* passesARepositoryWithoutProblems() {
  const root = yield* repositoryWith(CLEAN_SOURCE);
  const run = yield* mschIn(root, []);

  expect(run.stderr).toBe("");
  expect(run.stdout).toContain(NO_FINDING);
  expect(run.status).toBe(PASSED);
});

/** @hime5 msch.test.cli.linted-source */
const LINTED_SOURCE: Readonly<Record<string, string>> = {
  ...CLEAN_SOURCE,
  "README.md": "# fixture\n\nThis repository holds one answer.\n",
  ".github/workflows/verify.yml":
    "name: verify\non: push\npermissions: {}\njobs:\n  verify:\n    runs-on: ubuntu-latest\n    steps:\n      - run: node --version\n",
};

/** @hime5 msch.test.cli.linters */
const LINTERS = ["y8", "fu4", "wism", "h56m", "hime5"] as const;

/** @hime5 msch.test.cli.inspected */
const INSPECTED = "個のルールで検査して";

const acceptsItsSettings = Effect.fn(function* acceptsItsSettings(
  linter: (typeof LINTERS)[number],
) {
  const path = yield* Path.Path;
  const root = yield* repositoryWith(LINTED_SOURCE);
  const bins = path.join(import.meta.dirname, "..", "..", "node_modules", ".bin");
  const run = yield* runIn(root, [path.join(bins, linter)]);

  expect(run.stderr).toBe("");
  expect(run.stdout).toContain(INSPECTED);
});

/** @hime5 msch.test.cli.fails-and-shows-problems */
const failsAndShowsEveryProblem = Effect.gen(function* failsAndShowsEveryProblem() {
  const root = yield* repositoryWith(COMMENTED_SOURCES);
  const run = yield* mschIn(root, []);

  expect(run.status).toBe(FAILED);

  const flagged = pipe(run.stdout, Str.split("\n"), Arr.filter(Str.includes("comment")));

  expect(flagged).toHaveLength(Arr.length(Rec.keys(COMMENTED_SOURCES)));
});

/** @hime5 msch.test.cli.removed-setting-config */
const REMOVED_SETTING_CONFIG =
  'import { defineConfig } from "@r_masseater/msch";\n\nexport default defineConfig({\n  msch: { comments: {}, dependencies: {}, devDependencies: {}, fallow: {} },\n});\n';

/** @hime5 msch.test.cli.removed-settings */
const REMOVED_SETTINGS = 4;

/** @hime5 msch.test.cli.explains-removed-settings */
const explainsRemovedSettings = Effect.gen(function* explainsRemovedSettings() {
  const root = yield* repositoryWith({
    ...CLEAN_SOURCE,
    "vite.config.ts": REMOVED_SETTING_CONFIG,
  });
  const run = yield* mschIn(root, []);
  const flagged = pipe(run.stdout, Str.split("\n"), Arr.filter(Str.includes("removed-setting")));

  expect(run.status).toBe(FAILED);
  expect(flagged).toHaveLength(REMOVED_SETTINGS);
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
  const root = yield* repositoryWith(COMMENTED_SOURCES);
  yield* mschIn(root, []);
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

/** @hime5 msch.test.cli.prepare-flag */
const PREPARE_FLAG = "--prepare";

/** @hime5 msch.test.cli.no-tools */
const NO_TOOLS = { VPA_TOOLS: "0" };

/** @hime5 msch.test.cli.own-skills */
const OWN_SKILLS: Readonly<Record<string, string>> = {
  "docs/skills/release-notes/SKILL.md":
    "---\nname: release-notes\ndescription: Use when writing release notes.\n---\n\n# release-notes\n",
  "vite.config.ts":
    'import { defineConfig } from "@r_masseater/msch";\n\nexport default defineConfig({ skills: { "./docs/skills": { skills: "all" } } });\n',
};

/** @hime5 msch.test.cli.unpinned-tool */
const UNPINNED_TOOL: Readonly<Record<string, string>> = {
  "vite.config.ts":
    'import { defineConfig } from "@r_masseater/msch";\n\nexport default defineConfig({ dependencies: { "acme/tool": {} } });\n',
};

/** @hime5 msch.test.cli.prepare-links-skills */
const prepareLinksTheSkills = Effect.gen(function* prepareLinksTheSkills() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* repositoryWith(OWN_SKILLS);
  const run = yield* mschIn(root, [PREPARE_FLAG], NO_TOOLS);

  expect(run.status).toBe(PASSED);
  expect(run.stdout).toContain("Linked 2 skills into .agents/skills\n");

  const linked = yield* fs.readDirectory(path.join(root, ".agents", "skills"));

  expect(Arr.sort(linked, Str.Order)).toStrictEqual(["effect-ts", "release-notes"]);
});

/** @hime5 msch.test.cli.patched-tools */
const PATCHED_TOOLS = ["oxlint", "tsrs", "typescript"];

/** @hime5 msch.test.cli.prepare-patches-linters */
const preparePatchesTheLinters = Effect.gen(function* preparePatchesTheLinters() {
  const root = yield* repositoryWith({});
  const run = yield* mschIn(root, [PREPARE_FLAG], NO_TOOLS);
  const lines = Str.split(run.stderr, "\n");
  const patched = pipe(
    PATCHED_TOOLS,
    Arr.filter((name) =>
      pipe(
        lines,
        Arr.some((line) => pipe(Str.split(line, " "), Arr.contains(name))),
      ),
    ),
  );

  expect(run.status).toBe(PASSED);
  expect(patched).toStrictEqual(PATCHED_TOOLS);
});

/** @hime5 msch.test.cli.prepare-reads-tools */
const prepareReadsThePinnedTools = Effect.gen(function* prepareReadsThePinnedTools() {
  const root = yield* repositoryWith(UNPINNED_TOOL);
  const run = yield* mschIn(root, [PREPARE_FLAG]);

  expect(run.status).toBe(FAILED);
  expect(run.stderr).toContain("acme/tool");
});

/** @hime5 msch.test.cli.timeout */
const CLI_TIMEOUT = 120_000;

layer(Layer.merge(fixtureLayer, nodeServicesLayer))("msch CLI", (it) => {
  it.effect(
    "passes a repository without problems",
    () => passesARepositoryWithoutProblems,
    CLI_TIMEOUT,
  );

  it.effect.each(LINTERS)("writes settings that %s accepts", acceptsItsSettings, CLI_TIMEOUT);

  it.effect("explains each setting that msch no longer reads", () => explainsRemovedSettings);

  it.effect("fails and shows every problem", () => failsAndShowsEveryProblem, CLI_TIMEOUT);

  it.effect(
    "links the skills of vite.config.ts and of msch on --prepare",
    () => prepareLinksTheSkills,
    CLI_TIMEOUT,
  );

  it.effect(
    "patches Oxlint, tsrs and TypeScript with the Effect rules on --prepare",
    () => preparePatchesTheLinters,
    CLI_TIMEOUT,
  );

  it.effect(
    "installs the tools in vite.config.ts on --prepare, and fails on one without a version",
    () => prepareReadsThePinnedTools,
    CLI_TIMEOUT,
  );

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
