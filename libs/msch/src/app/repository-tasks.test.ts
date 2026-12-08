import { layer as nodeServicesLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { Effect, FileSystem, Option, Path, Stream } from "effect";
import { ChildProcess } from "effect/process";
import { describe, expect, it } from "vite-plus/test";

import type { WorkspaceSettings } from "#/features/build-workspace-settings/index.ts";

import { GIT_HOOKS, MSCH_VERIFY_COMMANDS, gitHooksOf, tasksOf } from "./repository-tasks.ts";

/** @hime5 msch.test.repository-tasks.workspace Minimal settings of a repository with one workspace and no extra tasks. */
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

/** @hime5 msch.test.repository-tasks.units Units of a repository with one workspace and a file outside it, one of whose paths needs quoting. */
const UNITS = [
  { name: ".", paths: ["README.md", "it's.md"] },
  { name: "libs/app", paths: ["libs/app"] },
];

/** @hime5 msch.test.repository-tasks.no-compat No workspace to check for publish compatibility, outside CI. */
const NO_COMPAT = { workspaces: [], inCi: false };

/** @hime5 msch.test.repository-tasks.compat Two workspaces to check for publish compatibility, outside CI. */
const COMPAT = {
  workspaces: [
    { directory: "libs/app", unrelated: [] },
    { directory: "libs/kit", unrelated: ["libs/app"] },
  ],
  inCi: false,
};

/** @hime5 msch.test.repository-tasks.usage Usage-meter endpoint that turns on metering of the checks. */
const USAGE = { endpoint: "https://usage.example" };

describe("check", () => {
  it("checks each unit in a task of its own, which check waits for", () => {
    const tasks = tasksOf({
      workspace: WORKSPACE,
      commands: {},
      usage: Option.none(),
      cargo: Option.none(),
      units: UNITS,
      compat: NO_COMPAT,
    });

    expect(tasks).toHaveProperty("check.dependsOn", ["check:.", "check:libs/app"]);
    expect(tasks).toHaveProperty(["check:libs/app", "dependsOn"], ["entries"]);
    expect(tasks).toHaveProperty("entries.cache.output", ["node_modules/.msch/entries.json"]);
    expect(tasks).toHaveProperty(
      ["check:libs/app", "command"],
      "TSRS_LINT_RUN_EXTERNAL_CODE=1 vp check --deny-warnings --continue-on-error --no-error-on-unmatched-pattern 'libs/app'",
    );
    expect(tasks).toHaveProperty(
      ["check:.", "command"],
      expect.stringMatching(/ 'README\.md' 'it'\\''s\.md'$/u),
    );
  });

  it("adds no task for a unit without paths", () => {
    const tasks = tasksOf({
      workspace: WORKSPACE,
      commands: {},
      usage: Option.none(),
      cargo: Option.none(),
      units: [{ name: ".", paths: [] }],
      compat: NO_COMPAT,
    });

    expect(tasks).toHaveProperty("check.dependsOn", []);
  });
});

describe("compat", () => {
  it("checks each workspace in a task of its own, one after another and only after msch, so the heaviest tasks never share memory, keyed on no workspace outside what it packs", () => {
    const tasks = tasksOf({
      workspace: WORKSPACE,
      commands: {},
      usage: Option.none(),
      cargo: Option.none(),
      units: UNITS,
      compat: COMPAT,
    });

    expect(tasks).toHaveProperty("compat.dependsOn", ["compat:libs/app", "compat:libs/kit"]);
    expect(tasks).toHaveProperty(["compat:libs/app", "dependsOn"], ["msch"]);
    expect(tasks).toHaveProperty(["compat:libs/kit", "dependsOn"], ["compat:libs/app"]);
    expect(tasks).toHaveProperty(["compat:libs/kit", "command"], "msch publish compat 'libs/kit'");
    expect(tasks).toHaveProperty(
      ["compat:libs/kit", "cache", "input"],
      expect.arrayContaining(["!libs/app/**", "pnpm-lock.yaml"]),
    );
  });

  it("leaves the workspace tasks out of compat in CI, where the compat jobs run them", () => {
    const tasks = tasksOf({
      workspace: WORKSPACE,
      commands: {},
      usage: Option.none(),
      cargo: Option.none(),
      units: UNITS,
      compat: { ...COMPAT, inCi: true },
    });

    expect(tasks).toHaveProperty("compat.dependsOn", []);
    expect(tasks).toHaveProperty(["compat:libs/kit", "command"], "msch publish compat 'libs/kit'");
  });
});

describe("daily", () => {
  it("leaves msch callers to a run by hand, which can read the other repositories", () => {
    const tasks = tasksOf({
      workspace: WORKSPACE,
      commands: {},
      usage: Option.none(),
      cargo: Option.none(),
      units: UNITS,
      compat: NO_COMPAT,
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
      units: UNITS,
      compat: NO_COMPAT,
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
      units: UNITS,
      compat: NO_COMPAT,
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
      units: UNITS,
      compat: NO_COMPAT,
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
      units: UNITS,
      compat: NO_COMPAT,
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
      units: UNITS,
      compat: NO_COMPAT,
    });

    expect(tasks).toHaveProperty("usage.command", "msch usage --endpoint https://usage.example");
  });
});

/** @hime5 msch.test.repository-tasks.passed Exit status of a successful audit task. */
const PASSED = 0;

/** @hime5 msch.test.repository-tasks.failed Exit status of an audit task that found new overrides. */
const FAILED = 1;

/** @hime5 msch.test.repository-tasks.audit-workspace Workspace manifest with an existing override that has an exit condition. */
const AUDIT_WORKSPACE = "overrides:\n  glob@<14.0.6: ^14.0.6 # exit: unused\n";

/** @hime5 msch.test.repository-tasks.added Security override line that the fake audit appends. */
const ADDED = "  ws@>=8.0.0 <8.23.0: ^8.23.0";

/** @hime5 msch.test.repository-tasks.added-line Appended override line with its newline. */
const ADDED_LINE = `${ADDED}\n`;

/** @hime5 msch.test.repository-tasks.audit-timeout Time limit for an audit run in a real shell. */
const AUDIT_TIMEOUT = 30_000;

const textOf = <Failure>(
  stream: Stream.Stream<Uint8Array, Failure>,
): Effect.Effect<string, Failure> => stream.pipe(Stream.decodeText(), Stream.mkString);

const fakeVp = (added: string): string =>
  `#!/bin/sh\nprintf '%s' '${added}' >> pnpm-workspace.yaml\n`;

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

/** @hime5 msch.test.repository-tasks.passes-when-audit-adds-nothing Verifies that the audit task passes and leaves the manifest as is when audit adds no override. */
const passesWhenAuditAddsNothing = Effect.gen(function* passesWhenAuditAddsNothing() {
  const run = yield* auditWith("");

  expect(run).toStrictEqual({ stderr: "", status: PASSED, workspace: AUDIT_WORKSPACE });
});

/** @hime5 msch.test.repository-tasks.reports-overrides-with-exit-conditions Verifies that the audit task fails, prints added overrides with an exit condition and restores the manifest. */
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

/** @hime5 msch.test.repository-tasks.one Assertion count of the test for hooks that reinstall dependencies. */
const ONE = 1;

/** @hime5 msch.test.repository-tasks.two Assertion count of the test for replacing only named hooks. */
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
