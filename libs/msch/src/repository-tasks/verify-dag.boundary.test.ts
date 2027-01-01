import { layer as nodeServicesLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import type { collectWorkspaceSettings } from "@r_masseater/msch-checks/build-workspace-settings";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import {
  Array as Arr,
  Effect,
  FileSystem,
  Layer,
  Option,
  Predicate,
  Record as Rec,
  Schema,
  Stream,
  String as Str,
  pipe,
} from "effect";
import { ChildProcess } from "effect/process";
import { expect } from "vite-plus/test";

import { tasksOf } from "./repository-tasks.ts";

type WorkspaceSettings = Effect.Success<ReturnType<typeof collectWorkspaceSettings>>;

/** @hime5 msch.test.verify-dag.passed */
const PASSED = 0;

/** @hime5 msch.test.verify-dag.missing-index */
const MISSING = -1;

/** @hime5 msch.test.verify-dag.timeout */
const TIMEOUT = 60_000;

/** @hime5 msch.test.verify-dag.package-json */
const PACKAGE_JSON = '{"name":"verify-dag-fixture","private":true,"type":"module"}\n';

/** @hime5 msch.test.verify-dag.kit-package-json */
const KIT_PACKAGE_JSON =
  '{"name":"@fixture/kit","version":"0.0.0","private":true,"scripts":{"build":"node ../../scripts/trace.mjs build"}}\n';

/** @hime5 msch.test.verify-dag.pnpm-workspace */
const PNPM_WORKSPACE = "packages:\n  - libs/*\n";

/** @hime5 msch.test.verify-dag.trace-script */
const TRACE_SCRIPT = `import { appendFileSync, readFileSync } from "node:fs";
const [, , taskName] = process.argv;
appendFileSync(new URL("../dag-trace.log", import.meta.url), taskName + "\\n");
if (taskName === "check:.") {
  const content = readFileSync("src/index.ts", "utf8");
  if (content.includes("FORBIDDEN_VIOLATION")) {
    process.stderr.write("violation detected in src/index.ts\\n");
    process.exit(1);
  }
}
`;

const encodeJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

const workspaceFixture = (): WorkspaceSettings => ({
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
  members: ["libs/kit"],
  plugins: [],
  packagedPlugins: [],
  crates: [],
  ignoredDirectories: [],
  testProjects: [{ root: "libs/kit", test: { name: "libs/kit" } }],
  tasks: { verify: [], test: [], native: [] },
  devDependencies: {},
  dependencies: {},
  indexSkill: Option.none(),
  fallow: [],
});

const dependsOnOf = (entry: unknown): readonly string[] => {
  if (Predicate.isObject(entry) && "dependsOn" in entry && Arr.isArray(entry["dependsOn"])) {
    return pipe(entry["dependsOn"], Arr.filter(Predicate.isString));
  }
  return [];
};

const isAggregatorTask = (entry: unknown): boolean =>
  Predicate.isObject(entry) &&
  "command" in entry &&
  Arr.isArray(entry["command"]) &&
  Arr.isReadonlyArrayEmpty(entry["command"]);

const executableDagFromTasksOf = (): Readonly<Record<string, unknown>> => {
  const generated = tasksOf({
    workspace: workspaceFixture(),
    added: ["custom-verify"],
    usage: Option.none(),
    cargo: Option.none(),
    units: [{ name: ".", paths: ["src/index.ts"] }],
    compat: {
      workspaces: [
        {
          directory: "libs/kit",
          name: "@fixture/kit",
          unrelated: [],
          builds: ["@fixture/kit#build"],
        },
      ],
      inCi: false,
    },
    treeShaking: [{ directory: "libs/kit", name: "@fixture/kit", unrelated: [] }],
    workflows: true,
    rootTests: true,
    manifests: Option.none(),
  });
  return pipe(
    Rec.toEntries({ ...generated, "custom-verify": { command: "echo custom" } }),
    Arr.map(([name, entry]): readonly [string, unknown] => {
      const deps = dependsOnOf(entry);
      if (isAggregatorTask(entry)) {
        return [name, { command: [], dependsOn: deps }] as const;
      }
      return [
        name,
        {
          command: `node scripts/trace.mjs '${name}'`,
          dependsOn: deps,
          cache: false,
        },
      ] as const;
    }),
    Rec.fromEntries,
  );
};

const viteConfigText = Effect.fn(function* viteConfigText() {
  const json = yield* encodeJson({ run: { cache: false, tasks: executableDagFromTasksOf() } });
  return `export default ${json};\n`;
});

const textOf = <Failure>(
  stream: Stream.Stream<Uint8Array, Failure>,
): Effect.Effect<string, Failure> => stream.pipe(Stream.decodeText(), Stream.mkString);

const runVerifyOn = Effect.fn(function* runVerifyOn(source: string) {
  const fs = yield* FileSystem.FileSystem;
  const configText = yield* viteConfigText();
  const root = yield* gitRepositoryWith({
    "package.json": PACKAGE_JSON,
    "pnpm-workspace.yaml": PNPM_WORKSPACE,
    "libs/kit/package.json": KIT_PACKAGE_JSON,
    "vite.config.ts": configText,
    "scripts/trace.mjs": TRACE_SCRIPT,
    "src/index.ts": source,
  });
  const handle = yield* ChildProcess.make("vp", ["run", "verify"], {
    cwd: root,
    extendEnv: true,
    stdin: "ignore",
  });
  const [stdout, stderr, status] = yield* Effect.all(
    [textOf(handle.stdout), textOf(handle.stderr), handle.exitCode],
    { concurrency: "unbounded" },
  );
  const traceText = yield* fs
    .readFileString(`${root}/dag-trace.log`)
    .pipe(Effect.catchReason("PlatformError", "NotFound", () => Effect.succeed("")));
  const executed = pipe(Str.split("\n")(traceText), Arr.map(Str.trim), Arr.filter(Str.isNonEmpty));
  return { stdout, stderr, status: Number(status), executed };
}, Effect.scoped);

const orderedChainSatisfied = (executed: readonly string[]): boolean => {
  const indexOf = (name: string): number => executed.indexOf(name);
  return (
    indexOf("entries") > MISSING &&
    indexOf("check:.") > indexOf("entries") &&
    indexOf("msch") > MISSING &&
    indexOf("compat:libs/kit") > indexOf("msch") &&
    indexOf("build") > MISSING &&
    indexOf("tree-shaking:libs/kit") > indexOf("build") &&
    indexOf("custom-verify") > MISSING &&
    indexOf("audit") > MISSING &&
    indexOf("deprecations") > MISSING &&
    indexOf("published") > MISSING
  );
};

/** @hime5 msch.test.verify-dag.clean-repo */
const cleanRepoPasses = Effect.gen(function* cleanRepoPasses() {
  const result = yield* runVerifyOn("export const value = 1;\n");

  expect(result.status).toBe(PASSED);
  expect(orderedChainSatisfied(result.executed)).toBe(true);
  expect(result.executed).not.toContain("daily");
  expect(result.executed).not.toContain("test");
});

/** @hime5 msch.test.verify-dag.violating-repo */
const violatingRepoFails = Effect.gen(function* violatingRepoFails() {
  const result = yield* runVerifyOn("export const FORBIDDEN_VIOLATION = 1;\n");

  expect(result.status).not.toBe(PASSED);
  expect(result.executed).toContain("entries");
  expect(result.executed).toContain("check:.");
});

layer(Layer.merge(fixtureLayer, nodeServicesLayer))("vp run verify DAG boundary", (it) => {
  it.effect(
    "executes the tasksOf verify DAG in topological order and exits 0 on a clean minimal git repository",
    () => cleanRepoPasses,
    TIMEOUT,
  );

  it.effect(
    "halts dependent tasks and exits non-zero when a violation fails check:. in the tasksOf verify DAG",
    () => violatingRepoFails,
    TIMEOUT,
  );
});
