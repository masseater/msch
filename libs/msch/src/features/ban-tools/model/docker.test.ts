import { layer } from "@effect/vitest";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkDocker } from "./docker.ts";

/**
 * Docker's command name, which the cases embed in files, commands and harmless mentions.
 * @hime5 msch.test.docker.cli
 */
const CLI = "docker";

/**
 * Compose command and file name that the check must flag.
 * @hime5 msch.test.docker.compose
 */
const COMPOSE = `${CLI}-compose`;

/**
 * Build file name that the check must flag in any directory.
 * @hime5 msch.test.docker.build-file
 */
const BUILD_FILE = "Dockerfile";

/**
 * Docker build action a workflow step uses, which counts as a Docker command.
 * @hime5 msch.test.docker.build-action
 */
const BUILD_ACTION = `${CLI}/build-push-action@v7`;

/**
 * Runs the Docker check on a repository made of the given files and lists each finding as path,
 * line and rule.
 */
const findingsFor = Effect.fn("findingsFor")(function* findingsFor(
  files: Readonly<Record<string, string>>,
) {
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

/**
 * Checks that Dockerfiles, ignore files and compose files are flagged while Containerfiles and
 * compose.yaml pass.
 * @hime5 msch.test.docker.flags-docker-files
 */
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

/**
 * Checks that Docker is flagged in workflow steps, tasks and processes spawned from TypeScript and
 * Rust.
 * @hime5 msch.test.docker.flags-docker-commands
 */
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

/**
 * Checks that podman and code or prose that only names or quotes Docker produce no finding.
 * @hime5 msch.test.docker.passes-podman-and-names
 */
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
  });

  expect(findings).toStrictEqual([]);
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
});
