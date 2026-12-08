import { layer } from "@effect/vitest";
import { groupOf } from "@r_masseater/node-repo/text";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles, nodeServicesLayer } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Layer, Option, String as Str, pipe } from "effect";
import { expect } from "vite-plus/test";

import { actionPath, pinned } from "./shared-actions.ts";
import { checkSharedInputs } from "./shared-inputs.ts";
import { lines } from "./workflow-fixture.test.support.ts";

const inputName = groupOf("name");
/** @hime5 msch.test.shared-inputs.input The input a finding names, read from its message. */
const INPUT = /the input `(?<name>[^`]+)`/u;

/** @hime5 msch.test.shared-inputs.broken-deploy A workflow that calls the shared verify and credentials without the inputs that broke main. */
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

/** @hime5 msch.test.shared-inputs.flags-the-calls-that-broke-main Checks that every call missing a required input of the pinned version is reported. */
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
    ".github/workflows/verify.yml:7 shard true",
    ".github/workflows/verify.yml:7 shards true",
    ".github/workflows/verify.yml:7 share true",
    ".github/workflows/verify.yml:7 task true",
    ".github/workflows/verify.yml:11 only false",
  ]);
});

layer(Layer.mergeAll(fixtureLayer, nodeServicesLayer))("shared inputs", (it) => {
  it.effect(
    "flags each required input of the pinned version that a call leaves out, as when main failed with VERIFY_TASK unset",
    () => flagsTheCallsThatBrokeMain,
  );
});
