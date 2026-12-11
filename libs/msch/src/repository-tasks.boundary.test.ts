import { layer as nodeServicesLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { Effect, FileSystem, Path, Stream } from "effect";
import { ChildProcess } from "effect/process";
import { expect } from "vite-plus/test";

import { MSCH_VERIFY_COMMANDS } from "./repository-tasks.ts";

/** @hime5 msch.test.repository-tasks.passed */
const PASSED = 0;

/** @hime5 msch.test.repository-tasks.failed */
const FAILED = 1;

/** @hime5 msch.test.repository-tasks.audit-workspace */
const AUDIT_WORKSPACE = "overrides:\n  glob@<14.0.6: ^14.0.6 # exit: unused\n";

/** @hime5 msch.test.repository-tasks.added */
const ADDED = "  ws@>=8.0.0 <8.23.0: ^8.23.0";

/** @hime5 msch.test.repository-tasks.added-line */
const ADDED_LINE = `${ADDED}\n`;

/** @hime5 msch.test.repository-tasks.audit-timeout */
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

/** @hime5 msch.test.repository-tasks.passes-when-audit-adds-nothing */
const passesWhenAuditAddsNothing = Effect.gen(function* passesWhenAuditAddsNothing() {
  const run = yield* auditWith("");

  expect(run).toStrictEqual({ stderr: "", status: PASSED, workspace: AUDIT_WORKSPACE });
});

/** @hime5 msch.test.repository-tasks.reports-overrides-with-exit-conditions */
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
