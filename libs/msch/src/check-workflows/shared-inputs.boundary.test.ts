import { expect, layer } from "@effect/vitest";
import { groupOf } from "@r_masseater/node-repo/text";
import { nodeServicesLayer } from "@r_masseater/repo-kit/node-repository-files";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Layer, Option, String as Str, pipe } from "effect";

import { GivenPinnedFiles } from "./pinned-catalog.ts";
import { actionPath, pinned } from "./shared-actions.ts";
import { checkSharedInputs } from "./shared-inputs.ts";

const lines = (...rows: readonly string[]): string => `${Arr.join(rows, "\n")}\n`;

const inputName = groupOf("name");
/** @hime5 msch.test.shared-inputs.input */
const INPUT = /the input `(?<name>[^`]+)`/u;

/** @hime5 msch.test.shared-inputs.pinned-actions */
const PINNED_ACTIONS = [
  {
    name: ".github/shared-actions/verify/action.yml",
    source: lines(
      "inputs:",
      "  task:",
      "    required: true",
      "  full-history:",
      "    required: true",
      "  save-caches:",
      "    required: true",
      "  shard:",
      "    required: true",
      "  shards:",
      "    required: true",
    ),
  },
  {
    name: ".github/shared-actions/credentials/action.yml",
    source: lines("inputs:", "  only:", "    required: true"),
  },
  {
    name: ".github/shared-actions/setup/action.yml",
    source: lines(
      "inputs:",
      "  cache:",
      "    required: true",
      "  toolchain:",
      "    required: true",
      "  root:",
      "    required: false",
    ),
  },
  {
    name: ".github/workflows/verify.yml",
    source: lines(
      "jobs:",
      "  shard:",
      "    runs-on: ubuntu-latest",
      "    steps:",
      "      - uses: $/.github/shared-actions/verify",
      "        with:",
      '          full-history: "true"',
      "          task: ci",
      '          save-caches: "false"',
      "  compat:",
      "    runs-on: ubuntu-latest",
      "    steps:",
      "      - uses: $/.github/shared-actions/credentials",
      "        with:",
      '          only: ""',
      "  deploy:",
      "    runs-on: ubuntu-latest",
      "    steps:",
      "      - uses: $/.github/shared-actions/credentials",
      "        with:",
      "          only: claude",
    ),
  },
];

/** @hime5 msch.test.shared-inputs.pinned-actions-layer */
const pinnedActionsLayer = Layer.succeed(GivenPinnedFiles, Option.some(PINNED_ACTIONS));

/** @hime5 msch.test.shared-inputs.broken-deploy */
const BROKEN_DEPLOY = lines(
  "on:",
  "  push:",
  "jobs:",
  "  verify:",
  "    runs-on: ubuntu-latest",
  "    steps:",
  `      - uses: ${pinned(actionPath("verify"))}`,
  "  deploy:",
  "    runs-on: ubuntu-latest",
  "    steps:",
  `      - uses: ${pinned(actionPath("credentials"))}`,
  "      - run: vp run deploy",
);

/** @hime5 msch.test.shared-inputs.old-setup */
const OLD_SETUP = lines(
  "on:",
  "  push:",
  "jobs:",
  "  verify:",
  "    runs-on: ubuntu-latest",
  "    steps:",
  `      - uses: ${pinned(actionPath("setup"))}`,
  "        with:",
  '          cache: "true"',
  '          toolchain: "none"',
  '          save: "false"',
  `      - uses: ${pinned(actionPath("setup"))}`,
  "        with:",
  '          cache: "false"',
  '          toolchain: "native"',
);

const reportedInputs = Effect.fn("reportedInputs")(function* reportedInputs(source: string) {
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith({ ".github/workflows/verify.yml": source });
  const problems = yield* checkSharedInputs(root);
  return pipe(
    sortProblems(problems),
    Arr.map(
      (problem) =>
        `${repositoryFiles.relative(root, problem.file)}:${String(problem.line)} ${Option.getOrElse(inputName(INPUT.exec(problem.message)), () => "")}`,
    ),
  );
});

/** @hime5 msch.test.shared-inputs.flags-undeclared-inputs */
const flagsUndeclaredInputs = Effect.gen(function* flagsUndeclaredInputs() {
  const found = yield* reportedInputs(OLD_SETUP);

  expect(found).toStrictEqual([".github/workflows/verify.yml:7 save"]);
});

/** @hime5 msch.test.shared-inputs.flags-the-calls-that-broke-main */
const flagsTheCallsThatBrokeMain = Effect.gen(function* flagsTheCallsThatBrokeMain() {
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith({ ".github/workflows/verify.yml": BROKEN_DEPLOY });
  const problems = yield* checkSharedInputs(root);
  const found = pipe(
    sortProblems(problems),
    Arr.map(
      (problem) =>
        `${repositoryFiles.relative(root, problem.file)}:${String(problem.line)} ${Option.getOrElse(inputName(INPUT.exec(problem.message)), () => "")} ${pipe(problem.message, Str.includes("Run `msch ci`"), String)}`,
    ),
  );

  expect(found).toStrictEqual([
    ".github/workflows/verify.yml:7 full-history true",
    ".github/workflows/verify.yml:7 save-caches true",
    ".github/workflows/verify.yml:7 shard false",
    ".github/workflows/verify.yml:7 shards false",
    ".github/workflows/verify.yml:7 task true",
    ".github/workflows/verify.yml:11 only false",
  ]);
});

layer(Layer.mergeAll(fixtureLayer, nodeServicesLayer, pinnedActionsLayer))(
  "shared inputs",
  (it) => {
    it.effect(
      "flags each required input of the pinned version that a call leaves out, as when main failed with VERIFY_TASK unset",
      () => flagsTheCallsThatBrokeMain,
    );

    it.effect(
      "flags an input that the pinned version does not declare and passes the inputs it declares",
      () => flagsUndeclaredInputs,
    );
  },
);
