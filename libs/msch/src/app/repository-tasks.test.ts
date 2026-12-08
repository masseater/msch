import { layer as nodeServicesLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { Effect, FileSystem, Option, Path, Stream } from "effect";
import { ChildProcess } from "effect/process";
import { describe, expect, it } from "vite-plus/test";

import type { WorkspaceSettings } from "#/features/build-workspace-settings/index.ts";

import { GIT_HOOKS, MSCH_VERIFY_COMMANDS, gitHooksOf, tasksOf } from "./repository-tasks.ts";

/**
 * Minimal settings of a repository with one workspace and no extra tasks.
 * @hime5 msch.test.repository-tasks.workspace
 */
const WORKSPACE: WorkspaceSettings = {
  lint: { overrides: [], shadcnUi: [], publicEntries: [], deployEntries: [], siteEntries: [] },
  members: ["libs/kit"],
  plugins: [],
  kinds: {},
  ignoredDirectories: [],
  testProjects: ["libs/kit"],
  tasks: { verify: [], test: [], native: [] },
  devDependencies: {},
  dependencies: {},
  indexSkill: Option.none(),
  fallow: [],
};

/**
 * Usage-meter endpoint that turns on metering of the checks.
 * @hime5 msch.test.repository-tasks.usage
 */
const USAGE = { endpoint: "https://usage.example" };

describe("compat", () => {
  it("packs the workspaces only after msch, so the heaviest tasks never share memory", () => {
    const tasks = tasksOf({
      workspace: WORKSPACE,
      commands: {},
      usage: Option.none(),
      cargo: Option.none(),
    });

    expect(tasks).toHaveProperty("compat.dependsOn", ["msch"]);
  });
});

describe("daily", () => {
  it("leaves msch callers to a run by hand, which can read the other repositories", () => {
    const tasks = tasksOf({
      workspace: WORKSPACE,
      commands: {},
      usage: Option.none(),
      cargo: Option.none(),
    });

    expect(tasks).toHaveProperty("daily.command", expect.not.stringContaining("msch callers"));
  });
});

describe("cargo", () => {
  it("adds no cargo task to a repository without a cargo workspace", () => {
    const tasks = tasksOf({
      workspace: WORKSPACE,
      commands: {},
      usage: Option.none(),
      cargo: Option.none(),
    });

    expect(tasks).not.toHaveProperty("cargo");
  });

  it("checks every crate of the cargo workspace in one cargo call keyed on its inputs", () => {
    const inputs = [{ pattern: "libs/**", base: "workspace" }] as const;
    const tasks = tasksOf({
      workspace: WORKSPACE,
      commands: {},
      usage: Option.none(),
      cargo: Option.some(inputs),
    });

    expect(tasks).toHaveProperty(
      "cargo.command",
      "cargo fmt --all --check && cargo clippy --workspace --all-targets --locked -- -D warnings",
    );
    expect(tasks).toHaveProperty("cargo.cache.input", [...inputs]);
    expect(tasks).toHaveProperty("verify.dependsOn", expect.arrayContaining(["cargo"]));
  });
});

describe("usage", () => {
  it("leaves the checks unmetered and adds no usage task without usage", () => {
    const tasks = tasksOf({
      workspace: WORKSPACE,
      commands: {},
      usage: Option.none(),
      cargo: Option.none(),
    });

    expect(tasks).not.toHaveProperty("usage");
    expect(tasks).toHaveProperty("msch.command", "FALLOW_TYPE_AWARE_BACKEND=tsrs msch");
  });

  it("meters the checks and sends the counters after them when usage is set", () => {
    const tasks = tasksOf({
      workspace: WORKSPACE,
      commands: {},
      usage: Option.some(USAGE),
      cargo: Option.none(),
    });

    expect(tasks).toHaveProperty(
      "msch.command",
      'USAGE_METER_SPOOL="$PWD/node_modules/.cache/usage-meter" FALLOW_TYPE_AWARE_BACKEND=tsrs msch',
    );
    expect(tasks).toHaveProperty("usage", {
      command: "msch usage --endpoint https://usage.example",
      dependsOn: ["check", "msch", "y8", "wism", "fu4"],
      cache: false,
    });
    expect(tasks).toHaveProperty("verify.dependsOn", expect.arrayContaining(["usage"]));
  });

  it("sends without a key flag when the endpoint takes no key", () => {
    const tasks = tasksOf({
      workspace: WORKSPACE,
      commands: {},
      usage: Option.some({ endpoint: "https://usage.example" }),
      cargo: Option.none(),
    });

    expect(tasks).toHaveProperty("usage.command", "msch usage --endpoint https://usage.example");
  });
});

/**
 * Exit status of a successful audit task.
 * @hime5 msch.test.repository-tasks.passed
 */
const PASSED = 0;

/**
 * Exit status of an audit task that found new overrides.
 * @hime5 msch.test.repository-tasks.failed
 */
const FAILED = 1;

/**
 * Workspace manifest with an existing override that has an exit condition.
 * @hime5 msch.test.repository-tasks.audit-workspace
 */
const AUDIT_WORKSPACE = "overrides:\n  glob@<14.0.6: ^14.0.6 # exit: unused\n";

/**
 * Security override line that the fake audit appends.
 * @hime5 msch.test.repository-tasks.added
 */
const ADDED = "  ws@>=8.0.0 <8.23.0: ^8.23.0";

/**
 * Appended override line with its newline.
 * @hime5 msch.test.repository-tasks.added-line
 */
const ADDED_LINE = `${ADDED}\n`;

/**
 * Time limit for an audit run in a real shell.
 * @hime5 msch.test.repository-tasks.audit-timeout
 */
const AUDIT_TIMEOUT = 30_000;

/** Decodes a byte stream into a string. */
const textOf = <Failure>(
  stream: Stream.Stream<Uint8Array, Failure>,
): Effect.Effect<string, Failure> => stream.pipe(Stream.decodeText(), Stream.mkString);

/** Shell script standing in for vp that appends the given text to the workspace manifest. */
const fakeVp = (added: string): string =>
  `#!/bin/sh\nprintf '%s' '${added}' >> pnpm-workspace.yaml\n`;

/**
 * Creates a temporary repository and a bin folder holding a fake vp that adds the given overrides.
 */
const fixtureWith = Effect.fn("fixtureWith")(function* fixtureWith(added: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "msch-audit-" });
  const bin = path.join(root, "bin");
  const repository = path.join(root, "repository");
  const files: readonly (readonly [string, string])[] = [
    [path.join(repository, "pnpm-workspace.yaml"), AUDIT_WORKSPACE],
    [path.join(repository, "pnpm-lock.yaml"), "lockfileVersion: '9.0'\n"],
    [path.join(bin, "vp"), fakeVp(added)],
  ];
  yield* Effect.forEach(
    files,
    ([file, text]) =>
      fs
        .makeDirectory(path.dirname(file), { recursive: true })
        .pipe(Effect.andThen(fs.writeFileString(file, text, { mode: 0o755 }))),
    { concurrency: 1, discard: true },
  );
  return { bin, repository };
});

/**
 * Runs the audit command in a fixture repository and returns its stderr, exit status and resulting
 * manifest.
 */
const auditWith = Effect.fn("auditWith")(function* auditWith(added: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const { bin, repository } = yield* fixtureWith(added);
  const script = 'PATH="$0:$PATH"; eval "$1"';
  const handle = yield* ChildProcess.make("sh", ["-c", script, bin, MSCH_VERIFY_COMMANDS.audit], {
    cwd: repository,
    extendEnv: true,
    stdin: "ignore",
  });
  const [stderr, status] = yield* Effect.all([textOf(handle.stderr), handle.exitCode], {
    concurrency: "unbounded",
  });
  const workspace = yield* fs.readFileString(path.join(repository, "pnpm-workspace.yaml"));
  return { stderr, status: Number(status), workspace };
}, Effect.scoped);

/**
 * Verifies that the audit task passes and leaves the manifest as is when audit adds no override.
 * @hime5 msch.test.repository-tasks.passes-when-audit-adds-nothing
 */
const passesWhenAuditAddsNothing = Effect.gen(function* passesWhenAuditAddsNothing() {
  const run = yield* auditWith("");

  expect(run).toStrictEqual({ stderr: "", status: PASSED, workspace: AUDIT_WORKSPACE });
});

/**
 * Verifies that the audit task fails, prints added overrides with an exit condition and restores
 * the manifest.
 * @hime5 msch.test.repository-tasks.reports-overrides-with-exit-conditions
 */
const reportsOverridesWithExitConditions = Effect.gen(
  function* reportsOverridesWithExitConditions() {
    const run = yield* auditWith(ADDED_LINE);

    expect(run.status).toBe(FAILED);
    expect(run.stderr).toContain(`${ADDED} # exit: unused`);
    expect(run.workspace).toBe(AUDIT_WORKSPACE);
  },
);

layer(nodeServicesLayer)("audit task", (audit) => {
  audit.effect(
    "passes when audit adds no override",
    () => passesWhenAuditAddsNothing,
    AUDIT_TIMEOUT,
  );
  audit.effect(
    "reports the overrides with exit conditions and leaves the repository unchanged",
    () => reportsOverridesWithExitConditions,
    AUDIT_TIMEOUT,
  );
});

/**
 * Assertion count of the test for hooks that reinstall dependencies.
 * @hime5 msch.test.repository-tasks.one
 */
const ONE = 1;

/**
 * Assertion count of the test for replacing only named hooks.
 * @hime5 msch.test.repository-tasks.two
 */
const TWO = 2;

describe(gitHooksOf, () => {
  it("reinstalls dependencies whenever the branch moves", () => {
    expect.assertions(ONE);

    expect(gitHooksOf()).toMatchObject({
      "post-checkout": ['[ "$3" = 0 ] || vp install'],
      "post-merge": ["vp install"],
      "post-rewrite": ["vp install"],
    });
  });

  it("replaces only the hooks the repository names", () => {
    expect.assertions(TWO);

    const hooks = gitHooksOf({ "pre-push": ["vp exec msch --pre-push", "vp run ci"] });

    expect(hooks["pre-push"]).toStrictEqual(["vp exec msch --pre-push", "vp run ci"]);
    expect(hooks["pre-commit"]).toStrictEqual(GIT_HOOKS["pre-commit"]);
  });
});
