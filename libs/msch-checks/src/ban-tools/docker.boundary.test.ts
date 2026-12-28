import { layer } from "@effect/vitest";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkDocker } from "./docker.ts";

/** @hime5 msch.test.docker.cli */
const CLI = "docker";

/** @hime5 msch.test.docker.compose */
const COMPOSE = `${CLI}-compose`;

/** @hime5 msch.test.docker.build-file */
const BUILD_FILE = "Dockerfile";

/** @hime5 msch.test.docker.build-action */
const BUILD_ACTION = `${CLI}/build-push-action@v7`;

const findingsFor = Effect.fn(function* findingsFor(files: Readonly<Record<string, string>>) {
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith(files);
  const problems = yield* checkDocker(root);
  return pipe(
    sortProblems(problems),
    Arr.map(
      (problem) =>
        `${repositoryFiles.relative(root, problem.file)}:${String(problem.line)} ${problem.rule}`,
    ),
  );
});

/** @hime5 msch.test.docker.flags-docker-files */
const flagsDockerFiles = Effect.gen(function* flagsDockerFiles() {
  const findings = yield* findingsFor({
    [`apps/server/${BUILD_FILE}`]: "FROM node:26\n",
    [`apps/server/${BUILD_FILE}.dev`]: "FROM node:26\n",
    [`apps/server/.${CLI}ignore`]: "node_modules\n",
    [`${COMPOSE}.yml`]: "services: {}\n",
    "apps/player/Containerfile": "FROM node:26\n",
    "apps/player/.containerignore": "node_modules\n",
    "compose.yaml": "services: {}\n",
  });

  expect(findings).toStrictEqual([
    `apps/server/.${CLI}ignore:1 docker-file`,
    `apps/server/${BUILD_FILE}:1 docker-file`,
    `apps/server/${BUILD_FILE}.dev:1 docker-file`,
    `${COMPOSE}.yml:1 docker-file`,
  ]);
});

/** @hime5 msch.test.docker.flags-docker-commands */
const flagsDockerCommands = Effect.gen(function* flagsDockerCommands() {
  const findings = yield* findingsFor({
    ".github/workflows/deploy.yml": pipe(
      [
        "jobs:",
        "  deploy:",
        "    steps:",
        `      - uses: ${BUILD_ACTION}`,
        `      - run: ${CLI} build --tag app .`,
        "",
      ],
      Arr.join("\n"),
    ),
    "vite.config.ts": `export const task = "${COMPOSE} up --detach";\n`,
    "src/build.ts": `ChildProcess.make(\n  "${CLI}",\n  ["build", "."],\n);\n`,
    "src/main.rs": `let mut command = Command::new("${CLI}");\n`,
    "src/run.ts": `execSync("${CLI} run --rm app");\nawait $\`${CLI} build .\`;\n`,
  });

  expect(findings).toStrictEqual([
    ".github/workflows/deploy.yml:4 docker-command",
    ".github/workflows/deploy.yml:5 docker-command",
    "src/build.ts:1 docker-command",
    "src/main.rs:1 docker-command",
    "src/run.ts:1 docker-command",
    "src/run.ts:2 docker-command",
    "vite.config.ts:1 docker-command",
  ]);
});

/** @hime5 msch.test.docker.passes-podman-and-names */
const passesPodmanAndNames = Effect.gen(function* passesPodmanAndNames() {
  const findings = yield* findingsFor({
    ".github/workflows/deploy.yml":
      "jobs:\n  deploy:\n    steps:\n      - run: podman build --tag app .\n",
    "src/build.ts": 'ChildProcess.make("podman", ["build", "."]);\n',
    "src/images.ts": `export const IMAGE = "${CLI}.io/library/node:26";\nexport const NAME = "${CLI}";\n`,
    "src/probes.ts": `export const PATHS = ["${COMPOSE}.yml", "/${CLI}file"];\n`,
    "docs/containers.md": `${CLI} build は使わない。\n`,
    "pnpm-lock.yaml": `packages:\n  is-${CLI}: {}\n`,
    "src/hints.rs": `const HINT: &str = "use \`${CLI} run\` in a script step";\n`,
    "src/cases.ts": `export const CASES = ["${CLI} run --rm app", "uses: ${CLI}://alpine"];\n`,
    "src/spawn.ts": `execSync("${CLI}.io/probe");\n`,
    "src/dynamic.go": `package main\nimport "os/exec"\nfunc f(cmd string) { _ = exec.Command(cmd, "${CLI}") }\n`,
  });

  expect(findings).toStrictEqual([]);
});

/** @hime5 msch.test.docker.flags-nested-docker-forms */
const flagsNestedDockerForms = Effect.gen(function* flagsNestedDockerForms() {
  const findings = yield* findingsFor({
    "src/run.go": `package main\nimport ("context"; "os/exec")\nfunc f() { _ = exec.Command("${CLI}", "ps") }\nfunc g(ctx context.Context) { _ = exec.CommandContext(ctx, "${CLI}", "ps") }\n`,
    "src/raw.rs": `fn f() { let _ = Command::new(r#"${CLI}"#); let _ = Command::new(br#"${CLI}"#); }\n`,
    "src/Run.cs": `class R { object F() => new ProcessStartInfo { FileName = "${CLI}" }; object G() => new ProcessStartInfo { FileName = """${CLI}""" }; object H() => new ProcessStartInfo { FileName = $"""${CLI}""" }; }\n`,
    "apps/api/Containerfile": `FROM node:26\nRUN --mount=type=cache,target=/root/.cache ${CLI} build .\nRUN ["${CLI}", "ps"]\nONBUILD RUN ["${CLI}", "ps"]\n`,
    "apps/worker/app.Containerfile": `FROM node:26\nRUN --mount=type=bind,source="a b",target=/mnt ["${CLI}", "ps"]\n`,
    "scripts/check.sh": `${CLI} -H tcp://127.0.0.1:2375 ps\n${COMPOSE} -f compose.yml up\n`,
    "src/wrap.ts": `cp.spawn("sh", ["-c", "${CLI} ps"]);\n`,
    "compose.yaml": `services:\n  app:\n    command: ["${CLI}", "ps"]\n`,
    "settings.jsonc": `{\n  // comment before scripts\n  "scripts": {\n    "up": "${CLI} ps",\n    "nested": [{ "cmd": "${CLI} ps" }]\n  }\n}\n`,
    "trailing.jsonc": `{\n  "scripts": {\n    "up": ["${CLI}", "ps"]\n  }\n}\n// trailing comment without newline`,
    "src/computed.ts": `cp["spawn"]("${CLI}", ["ps"]);\n`,
    "apps/escape/Containerfile": `FROM node:26\nRUN --label=a\\ b ${CLI} ps\nRUN ["${CLI}", \\\n"ps"]\n`,
    "src/Qualified.cs": `class Q { object F() => System.Diagnostics.Process.Start("${CLI}"); }\n`,
    "steps.yaml": `steps:\n  - run:\n      - ${CLI} ps\n  - run:\n      command: ${CLI} ps\n`,
    "mise.toml": `[tasks.run]\nrun = "${CLI} ps"\n`,
  });

  expect(findings).toStrictEqual([
    "apps/api/Containerfile:2 docker-command",
    "apps/api/Containerfile:3 docker-command",
    "apps/api/Containerfile:4 docker-command",
    "apps/escape/Containerfile:2 docker-command",
    "apps/escape/Containerfile:3 docker-command",
    "apps/worker/app.Containerfile:2 docker-command",
    "compose.yaml:3 docker-command",
    "mise.toml:2 docker-command",
    "scripts/check.sh:1 docker-command",
    "scripts/check.sh:2 docker-command",
    "settings.jsonc:4 docker-command",
    "settings.jsonc:5 docker-command",
    "src/Qualified.cs:1 docker-command",
    "src/Run.cs:1 docker-command",
    "src/Run.cs:1 docker-command",
    "src/Run.cs:1 docker-command",
    "src/computed.ts:1 docker-command",
    "src/raw.rs:1 docker-command",
    "src/raw.rs:1 docker-command",
    "src/run.go:3 docker-command",
    "src/run.go:4 docker-command",
    "src/wrap.ts:1 docker-command",
    "steps.yaml:3 docker-command",
    "steps.yaml:5 docker-command",
    "trailing.jsonc:3 docker-command",
  ]);
});

/** @hime5 msch.test.docker.flags-deep-docker-forms */
const flagsDeepDockerForms = Effect.gen(function* flagsDeepDockerForms() {
  const findings = yield* findingsFor({
    "apps/heredoc/Containerfile": `FROM node:26\nRUN <<EOF\n${CLI} ps\nEOF\n`,
    "src/paren.ts": `(cp.spawn)("${CLI}", ["ps"]);\n`,
    "src/computed-tag.ts": `obj["$"]\`${CLI} ps\`;\n`,
    "alias.yaml": `base: &c "${CLI} ps"\nsteps:\n  - run: *c\n`,
    "seq-alias.yaml": `step: &s\n  run: ${CLI} ps\nbin: &b ${CLI}\nsteps:\n  - *s\n  - command: [*b, ps]\n`,
    "mise.toml": `[tasks.safe]\nrun = ["echo", "${CLI}"]\n`,
  });

  expect(findings).toStrictEqual([
    "alias.yaml:1 docker-command",
    "apps/heredoc/Containerfile:3 docker-command",
    "seq-alias.yaml:2 docker-command",
    "seq-alias.yaml:6 docker-command",
    "src/computed-tag.ts:1 docker-command",
    "src/paren.ts:1 docker-command",
  ]);
});

/** @hime5 msch.test.docker.flags-iteration-nine-forms */
const flagsIterationNineDockerForms = Effect.gen(function* flagsIterationNineDockerForms() {
  const findings = yield* findingsFor({
    "src/nested.ts": `wrapper(exec("${CLI} ps"));\n`,
    "src/unwrapped.ts": `cp[("exec")]("${CLI} ps");\ncp["exec" as const]("${CLI} ps");\n(ChildProcess).make("${CLI}", ["ps"]);\nChildProcess["make"]("${CLI}", ["ps"]);\n(0, exec)("${CLI} ps");\nexec(("${CLI} ps"));\nspawn("sh", ["-c", "${CLI} ps"] as const);\n`,
    "agent.json": `{ "command": "sh", "args": ["-c", "${CLI} ps"] }\n`,
    "apps/andor/Containerfile": `FROM node:26\nRUN set -e && <<EOF\n${CLI} ps\nEOF\n`,
    "apps/sh-heredoc/Containerfile": `FROM node:26\nRUN sh <<EOF\n${CLI} ps\nEOF\n`,
    "non-string.yaml": `steps:\n  - command: [123, "${CLI}"]\n`,
  });

  expect(findings).toStrictEqual([
    "agent.json:1 docker-command",
    "apps/andor/Containerfile:3 docker-command",
    "apps/sh-heredoc/Containerfile:3 docker-command",
    "src/nested.ts:1 docker-command",
    "src/unwrapped.ts:1 docker-command",
    "src/unwrapped.ts:2 docker-command",
    "src/unwrapped.ts:3 docker-command",
    "src/unwrapped.ts:4 docker-command",
    "src/unwrapped.ts:5 docker-command",
    "src/unwrapped.ts:6 docker-command",
    "src/unwrapped.ts:7 docker-command",
  ]);
});

/** @hime5 msch.test.docker.flags-iteration-ten-forms */
const flagsIterationTenDockerForms = Effect.gen(function* flagsIterationTenDockerForms() {
  const findings = yield* findingsFor({
    "package.json": `{ "scripts": { "build": { "command": "sh", "args": ["-c", "${CLI} ps"] } } }\n`,
    "src/chain.ts": `(cp?.exec)("${CLI} ps");\nEffect.ChildProcess.make("${CLI}", ["ps"]);\n`,
    "apps/env-heredoc/Containerfile": `FROM node:26\nRUN env bash <<'EOF'\n${CLI} ps\nEOF\n`,
    "apps/nested-heredoc/Containerfile": `FROM node:26\nRUN sh -c 'sh <<EOF\n${CLI} ps\nEOF'\n`,
    "cmd-args.yaml": `command: sh\nargs: ["-c", "${CLI} ps"]\nrun: ["${CLI}", "ps"]\n`,
    "cmd-args.toml": `[mcp_servers.demo]\ncommand = "sh"\nargs = ["-c", "${CLI} ps"]\n`,
  });

  expect(findings).toStrictEqual([
    "apps/env-heredoc/Containerfile:3 docker-command",
    "apps/nested-heredoc/Containerfile:2 docker-command",
    "cmd-args.toml:2 docker-command",
    "cmd-args.yaml:1 docker-command",
    "cmd-args.yaml:3 docker-command",
    "package.json:1 docker-command",
    "src/chain.ts:1 docker-command",
    "src/chain.ts:2 docker-command",
  ]);
});

/** @hime5 msch.test.docker.flags-iteration-eleven-forms */
const flagsIterationElevenDockerForms = Effect.gen(function* flagsIterationElevenDockerForms() {
  const findings = yield* findingsFor({
    "dotted-safe.toml": `foo.args = ["-c", "${CLI} ps"]\ncommand = "sh"\n`,
    "dotted-hit.toml": `other.args = ["--flag"]\nserver.command = "sh"\nserver.args = ["-c", "${CLI} ps"]\n`,
    "run-list.toml": `[tasks.dev]\nrun = ["echo ok", "${CLI} ps"]\n`,
    "run-list.yaml": `run: ["echo ok", "${CLI} ps"]\n`,
    "run-argv-safe.yaml": `run: ["echo", "${CLI}"]\n`,
    "mise.toml": `[tools.${CLI}]\nversion = "1.0.0"\nrun = "${CLI} ps"\n`,
    "apps/env-split-heredoc/Containerfile": `FROM node:26\nRUN env -S "sh" <<EOF\n${CLI} ps\nEOF\n`,
    "apps/cont-mount/Containerfile": `FROM node:26\nRUN \\\n  --mount=type=cache,target=/root/.cache \\\n  ${CLI} ps\n`,
    "apps/data-heredoc/Containerfile": `FROM node:26\nRUN sh -c "cat" <<EOF\n${CLI} ps\nEOF\n`,
    "src/shell.go": `package p\nimport "os/exec"\nfunc f() { _ = exec.Command("sh", "-c", "${CLI} ps") }\n`,
    "src/shell.rs": `fn f() { let _ = Command::new("sh").arg("-c").arg("${CLI} ps"); let _ = Command::new("sh").args(["-c", "${CLI} ps"]); }\n`,
    "src/Shell.cs": `class S { void F() { Process.Start("sh", "-c \\"${CLI} ps\\""); } }\n`,
  });

  expect(findings).toStrictEqual([
    "apps/cont-mount/Containerfile:4 docker-command",
    "apps/env-split-heredoc/Containerfile:3 docker-command",
    "dotted-hit.toml:2 docker-command",
    "mise.toml:1 docker-command",
    "mise.toml:3 docker-command",
    "run-list.toml:2 docker-command",
    "run-list.yaml:1 docker-command",
    "src/Shell.cs:1 docker-command",
    "src/shell.go:3 docker-command",
    "src/shell.rs:1 docker-command",
    "src/shell.rs:1 docker-command",
  ]);
});

/** @hime5 msch.test.docker.flags-iteration-twelve-forms */
const flagsIterationTwelveDockerForms = Effect.gen(function* flagsIterationTwelveDockerForms() {
  const findings = yield* findingsFor({
    "apps/crlf-mount/Containerfile": `FROM node:26\nRUN --mount=type=bind,ro\\\r\n,source=a,target=b ${CLI} ps\n`,
    "apps/exec-heredoc/Containerfile": `FROM node:26\nRUN ["sh", "-c", "sh <<EOF\\n${CLI} ps\\nEOF"]\n`,
    "apps/exec-env-heredoc/Containerfile": `FROM node:26\nRUN ["env", "-S", "sh <<EOF\\n${CLI} ps\\nEOF"]\n`,
    "mixed-run.toml": `[tasks.dev]\nrun = [{ task = "clean" }, "${CLI} build ."]\n`,
    "mixed-run.yaml": `run: [${CLI}, ps, { task: clean }]\n`,
    "comment-run.yaml": `run: ["# step", "${CLI}"]\n`,
    "bare-run.toml": `[tasks.dev]\nrun = ["echo ok", "${CLI}"]\n`,
    "src/Interpolated.cs": `class S { void F() { Process.Start("sh", $"-c \\"${CLI} ps\\""); } }\n`,
    "alias-dedupe.yaml": `a: &a\n  run: "${CLI} ps"\nb: *a\n`,
  });

  expect(findings).toStrictEqual([
    "alias-dedupe.yaml:2 docker-command",
    "apps/crlf-mount/Containerfile:3 docker-command",
    "apps/exec-env-heredoc/Containerfile:2 docker-command",
    "apps/exec-heredoc/Containerfile:2 docker-command",
    "bare-run.toml:2 docker-command",
    "comment-run.yaml:1 docker-command",
    "mixed-run.toml:2 docker-command",
    "mixed-run.yaml:1 docker-command",
    "src/Interpolated.cs:1 docker-command",
  ]);
});

/** @hime5 msch.test.docker.flags-iteration-thirteen-forms */
const flagsIterationThirteenDockerForms = Effect.gen(function* flagsIterationThirteenDockerForms() {
  const findings = yield* findingsFor({
    "apps/crlf-sh/Containerfile": `FROM node:26\r\nRUN sh <<EOF\r\n${CLI} ps\r\nEOF\r\n`,
    "apps/crlf-heredoc/Containerfile": `FROM node:26\r\nRUN <<EOF\r\necho ok\r\n${CLI} ps\r\nEOF\r\n`,
    "apps/crlf-cont/Containerfile": `FROM node:26\r\nRUN ${CLI} \\\r\n  ps\r\n`,
    "src/crlf.ts": `exec("${CLI} ps\\r\\n");\nexec("${CLI} \\\\\\r\\n ps");\n`,
    "src/script.csx": `Process.Start("${CLI}", "ps");\n`,
    "src/Escaped.cs": `class S { void F(string f) { Process.Start("sh", $"-c \\"${CLI} ps\\" \\x20"); Process.Start("sh", $"-c \\"${CLI} ps {f}\\""); Process.Start("sh", $"""\n-c "${CLI} ps {f}"\n"""); Process.Start("sh", ["-c", "${CLI} ps"]); } }\n`,
    "merge-cmd.yaml": `b: &b\n  args: ["-c", "${CLI} ps"]\ns:\n  <<: *b\n  command: sh\n`,
    "merge-seq.yaml": `b: &b\n  args: ["-c", "${CLI} ps"]\ns:\n  <<: [*b]\n  command: sh\n`,
    "merge-args.yaml": `b: &b\n  command: sh\ns:\n  <<: *b\n  args: ["-c", "${CLI} ps"]\n`,
    "merge-run.yaml": `b: &b\n  args: ["-c", "${CLI} ps"]\nrun:\n  - <<: *b\n    command: sh\n`,
    "heredoc.yaml": `svc:\n  run: |\n    sh <<EOF\n    ${CLI} ps\n    EOF\n`,
    "heredoc-str.toml": `[tasks.dev]\nrun = """\nsh <<EOF\n${CLI} ps\nEOF\n"""\n`,
    "heredoc-arr.toml": `[tasks.dev]\nrun = ["sh", "-c", "sh <<EOF\\n${CLI} ps\\nEOF"]\n`,
    "src/heredoc.ts": `spawn("sh", ["-c", "sh <<EOF\\n${CLI} ps\\nEOF"]);\nspawn("env", ["-S", "sh <<EOF\\n${CLI} ps\\nEOF"]);\n`,
    "heredoc.json": `{"command": "sh", "args": ["-c", "sh <<EOF\\n${CLI} ps\\nEOF"]}\n`,
    "run.json": `{"run": "${CLI} ps"}\n`,
  });

  expect(findings).toStrictEqual([
    "apps/crlf-cont/Containerfile:2 docker-command",
    "apps/crlf-heredoc/Containerfile:4 docker-command",
    "apps/crlf-sh/Containerfile:3 docker-command",
    "heredoc-arr.toml:2 docker-command",
    "heredoc-str.toml:2 docker-command",
    "heredoc.json:1 docker-command",
    "heredoc.yaml:2 docker-command",
    "merge-args.yaml:2 docker-command",
    "merge-cmd.yaml:5 docker-command",
    "merge-run.yaml:5 docker-command",
    "merge-seq.yaml:5 docker-command",
    "run.json:1 docker-command",
    "src/Escaped.cs:1 docker-command",
    "src/Escaped.cs:1 docker-command",
    "src/Escaped.cs:1 docker-command",
    "src/Escaped.cs:3 docker-command",
    "src/crlf.ts:1 docker-command",
    "src/crlf.ts:2 docker-command",
    "src/heredoc.ts:1 docker-command",
    "src/heredoc.ts:2 docker-command",
    "src/script.csx:1 docker-command",
  ]);
});

/** @hime5 msch.test.docker.iteration-fourteen */
const flagsIterationFourteenDockerForms = Effect.gen(function* flagsIterationFourteenDockerForms() {
  const findings = yield* findingsFor({
    "scripts-sibling.json": `{"scripts":{"run":"echo ok","command":"echo ok","build":"${CLI} build .","task":{"command":"sh","args":["-c","${CLI} ps"]}}}\n`,
    "quoted-merge.yaml": `b: &b\n  args: ["-c", "${CLI} ps"]\nchild:\n  "<<": *b\n  command: sh\n`,
    "apps/esc-sh/Containerfile": `# escape=\`\nFROM alpine\nRUN echo ok \`\n    && ${CLI} ps\n`,
    "apps/esc-exec/Containerfile": `# escape=\`\nFROM alpine\nRUN ["${CLI}", \`\n    "ps"]\n`,
    "apps/esc-flag/Containerfile": `# escape=\`\nFROM alpine\nRUN --mount=type=bind,source="a b",target=/t \`\n    ["${CLI}", "ps"]\n`,
    "src/Verbatim.cs": `class C { void M() { Process.Start("sh", $@"-c ""{x}; ${CLI} ps"""); Process.Start(("${CLI}"), (string)"ps"); Process.Start("sh", ($"-c \\"${CLI} ps {u}\\"")); } }`,
    "src/lib.rs": `fn f() { Command::new(&"${CLI}").status(); Command::new(("${CLI}")).status(); Command::new("sh").args(&(["-c", "${CLI} ps"])).status(); Command::new("sh").args(&["-c", "${CLI} ps"][..]).status(); }`,
    "src/main.go": `package p\nfunc f() { exec.Command(("${CLI}"), ("ps")) }`,
  });

  expect(findings).toStrictEqual([
    "apps/esc-exec/Containerfile:3 docker-command",
    "apps/esc-flag/Containerfile:4 docker-command",
    "apps/esc-sh/Containerfile:3 docker-command",
    "scripts-sibling.json:1 docker-command",
    "scripts-sibling.json:1 docker-command",
    "src/Verbatim.cs:1 docker-command",
    "src/Verbatim.cs:1 docker-command",
    "src/Verbatim.cs:1 docker-command",
    "src/lib.rs:1 docker-command",
    "src/lib.rs:1 docker-command",
    "src/lib.rs:1 docker-command",
    "src/lib.rs:1 docker-command",
    "src/main.go:2 docker-command",
  ]);
});

layer(fixtureLayer)("Docker is not used", (it) => {
  it.effect("flags files named for Docker", () => flagsDockerFiles);

  it.effect(
    "flags Docker commands and actions in workflows, tasks and spawned processes",
    () => flagsDockerCommands,
  );

  it.effect(
    "passes podman and source code that only names or quotes Docker",
    () => passesPodmanAndNames,
  );

  it.effect(
    "flags nested native strings, initializers, BuildKit RUN forms, flags and sequence commands",
    () => flagsNestedDockerForms,
  );

  it.effect(
    "flags heredocs, parenthesized or computed shell calls, and YAML aliases without false positives on TOML args",
    () => flagsDeepDockerForms,
  );

  it.effect(
    "flags nested calls, unwrapped TS/sequence expressions, JSON command+args, and compound/shell heredocs",
    () => flagsIterationNineDockerForms,
  );

  it.effect(
    "flags nested JSON script objects, optional-chained/namespaced calls, wrapped/nested heredocs, and YAML/TOML sibling args",
    () => flagsIterationTenDockerForms,
  );
});

layer(fixtureLayer)("Docker deep AST forms", (it) => {
  it.effect(
    "flags dotted TOML args, script arrays, env -S/continued heredocs, and nested native shell args without data-heredoc or argv false positives",
    () => flagsIterationElevenDockerForms,
  );

  it.effect(
    "flags CRLF BuildKit continuations, exec-form heredocs, mixed/comment/bare run arrays, C# interpolated strings, and deduplicates YAML aliases",
    () => flagsIterationTwelveDockerForms,
  );

  it.effect(
    "flags CRLF shell inputs, .csx, C# escapes/interpolations/collections, YAML merge keys, shared heredocs, and JSON run keys",
    () => flagsIterationThirteenDockerForms,
  );

  it.effect(
    "flags JSON scripts siblings, Dockerfile escape directives, C# verbatim interpolated quotes, and native expression wrappers",
    () => flagsIterationFourteenDockerForms,
  );
});

/** @hime5 msch.test.docker.iteration-fifteen */
const flagsIterationFifteenDockerForms = Effect.gen(function* flagsIterationFifteenDockerForms() {
  const findings = yield* findingsFor({
    "src/tag.ts": `ChildProcess.make\`${CLI} ps\`;\n`,
    "tag-merge.yaml": `b: &b\n  args: ["-c", "${CLI} ps"]\nchild:\n  !!str <<: *b\n  command: sh\n`,
    "scripts-nested-run.json": `{"scripts":{"task":{"run":{"sub":"${CLI} ps"}}}}\n`,
    "apps/comment-cont/Containerfile": `FROM alpine\nRUN echo ok \\\n# comment\n  && ${CLI} ps\n`,
    "apps/esc-heredoc/Containerfile": `# escape=\`\nFROM alpine\nRUN sh <<EOF\necho \`\n${CLI} ps\nEOF\n`,
    "apps/esc-sq/Containerfile": `# escape=\`\nFROM alpine\nRUN sh -c 'echo ;\`\n${CLI} ps'\n`,
    "src/Comments.cs": `class C { void M() { Process.Start(/* c */ "${CLI}", "ps"); } }\n`,
    "src/comments.rs": `fn f() { Command::new(/* c */ "${CLI}").arg("ps"); Command::new((/* c */ "${CLI}")).arg("ps"); (Command::new("${CLI}")).arg("ps"); Command::new("${CLI}" as &str).arg("ps"); }\n`,
    "src/comments.go": `package p\nfunc f() { exec.Command(/* c */ "${CLI}", "ps"); exec.Command(string("${CLI}"), "ps"); exec.Command("${CLI}", []string{"ps"}...) }\n`,
    "heredocs.yaml": `svc:\n  run: |\n    { sh; } <<EOF\n    ${CLI} ps\n    EOF\n    sh -c 'sh' <<EOF\n    ${CLI} images\n    EOF\n    cat <<EOF | sh\n    ${CLI} build .\n    EOF\n`,
  });

  expect(findings).toStrictEqual([
    "apps/comment-cont/Containerfile:2 docker-command",
    "apps/esc-heredoc/Containerfile:3 docker-command",
    "apps/esc-heredoc/Containerfile:4 docker-command",
    "apps/esc-sq/Containerfile:3 docker-command",
    "heredocs.yaml:2 docker-command",
    "heredocs.yaml:2 docker-command",
    "heredocs.yaml:2 docker-command",
    "scripts-nested-run.json:1 docker-command",
    "src/Comments.cs:1 docker-command",
    "src/comments.go:2 docker-command",
    "src/comments.go:2 docker-command",
    "src/comments.go:2 docker-command",
    "src/comments.rs:1 docker-command",
    "src/comments.rs:1 docker-command",
    "src/comments.rs:1 docker-command",
    "src/comments.rs:1 docker-command",
    "src/tag.ts:1 docker-command",
  ]);
});

layer(fixtureLayer)("Docker iteration fifteen AST forms", (it) => {
  it.effect(
    "flags tagged templates, !!str merge safety, nested scripts.run objects, Containerfile comments/escapes, native comments/casts/variadics, and compound/pipeline heredocs",
    () => flagsIterationFifteenDockerForms,
  );
});

/** @hime5 msch.test.docker.iteration-sixteen */
const flagsIterationSixteenDockerForms = Effect.gen(function* flagsIterationSixteenDockerForms() {
  const findings = yield* findingsFor({
    "negative-heredocs.yaml": `svc:\n  run: |\n    FOO=bar <<EOF\n    ${CLI} ps\n    EOF\n    cat <<EOF | A=1\n    ${CLI} images\n    EOF\n    cat <<EOF | { A=1; cat; }\n    ${CLI} build .\n    EOF\n    cat <<EOF | echo hi | sh\n    ${CLI} pull alpine\n    EOF\n`,
    "custom-tag-merge.yaml": `b: &b\n  args: ["-c", "${CLI} ps"]\nchild:\n  !custom <<: *b\n  command: sh\n`,
    "compound-heredocs.yaml": `svc:\n  run: |\n    { cat <<EOF; } | sh\n    ${CLI} ps\n    EOF\n    (cat <<EOF) | sh\n    ${CLI} images\n    EOF\n`,
    "pipeline-filters.yaml": `svc:\n  run: |\n    cat <<EOF | cat | sh\n    ${CLI} ps\n    EOF\n    cat <<EOF | tee /tmp/x | sh\n    ${CLI} images\n    EOF\n    cat <<EOF | sed s/a/b/ | sh\n    ${CLI} build .\n    EOF\n    cat <<EOF | (cat) | sh\n    ${CLI} pull alpine\n    EOF\n    cat <<EOF | sh -c "cat" | sh\n    ${CLI} push alpine\n    EOF\n`,
    "apps/flag-comment/Containerfile": `FROM alpine\nRUN --mount=type=cache,target=/c \\\n# comment\n  --network=none \\\n  ${CLI} ps\n`,
    "apps/exec-comment/Containerfile": `FROM alpine\nRUN ["${CLI}", \\\n# comment\n  "ps"]\n`,
    "scripts-null-run.json": `{"scripts":{"build":{"run":null,"deploy":"${CLI} ps"}}}\n`,
    "src/ref_builder.rs": `fn f() { (&mut Command::new("sh")).arg("-c").arg("${CLI} ps"); Command::new("sh").args(["-c", "${CLI} ps"].as_slice()); }\n`,
    "src/conversions.go": `package p\nfunc f() { exec.Command("sh", string([]byte("-c")), "${CLI} ps"); exec.Command("sh", []string{0: "-c", 1: "${CLI} ps"}...); }\n`,
  });

  expect(findings).toStrictEqual([
    "apps/exec-comment/Containerfile:2 docker-command",
    "apps/flag-comment/Containerfile:5 docker-command",
    "compound-heredocs.yaml:2 docker-command",
    "compound-heredocs.yaml:2 docker-command",
    "pipeline-filters.yaml:2 docker-command",
    "pipeline-filters.yaml:2 docker-command",
    "pipeline-filters.yaml:2 docker-command",
    "pipeline-filters.yaml:2 docker-command",
    "pipeline-filters.yaml:2 docker-command",
    "scripts-null-run.json:1 docker-command",
    "src/conversions.go:2 docker-command",
    "src/conversions.go:2 docker-command",
    "src/ref_builder.rs:1 docker-command",
    "src/ref_builder.rs:1 docker-command",
  ]);
});

layer(fixtureLayer)("Docker iteration sixteen AST forms", (it) => {
  it.effect(
    "handles multi-stage forwarding heredocs, BuildKit/exec comments, null scripts.run, custom merge tags, Rust refs/adapters, and Go conversions/keyed elements",
    () => flagsIterationSixteenDockerForms,
  );
});
