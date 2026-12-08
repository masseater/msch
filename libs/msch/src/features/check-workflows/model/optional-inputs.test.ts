import { layer } from "@effect/vitest";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles, nodeServicesLayer } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Layer, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkOptionalInputs } from "./optional-inputs.ts";

/** Joins lines into a file body ending with a newline. */
const lines = (text: readonly string[]): string => pipe([...text, ""], Arr.join("\n"));

/**
 * Composite action fixture with one required input and one input that only has a default.
 * @hime5 msch.test.optional-inputs.action
 */
const ACTION = lines([
  "name: setup",
  "inputs:",
  "  cache:",
  "    required: true",
  "  save:",
  '    default: "false"',
  "runs:",
  "  using: composite",
  "  steps: []",
]);

/**
 * Reusable workflow fixture with a required input, an input marked not required and a secret
 * without required.
 * @hime5 msch.test.optional-inputs.reusable
 */
const REUSABLE = lines([
  "on:",
  "  workflow_call:",
  "    inputs:",
  "      full-check:",
  "        type: boolean",
  "        required: true",
  "      depth:",
  "        type: number",
  "        required: false",
  "    secrets:",
  "      TOKEN:",
  "  pull_request:",
  "jobs: {}",
]);

/**
 * Manually dispatched workflow fixture whose optional input must not be reported, since only
 * callable workflows are checked.
 * @hime5 msch.test.optional-inputs.dispatched
 */
const DISPATCHED = lines([
  "on:",
  "  workflow_dispatch:",
  "    inputs:",
  "      ref:",
  '        default: "main"',
  "jobs: {}",
]);

/**
 * Checks that each input and secret of actions and reusable workflows lacking required true is
 * reported, but dispatch inputs are not.
 * @hime5 msch.test.optional-inputs.flags-every-input-that-is-not-required
 */
const flagsEveryInputThatIsNotRequired = Effect.gen(function* flagsEveryOptionalInput() {
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith({
    ".github/actions/setup/action.yml": ACTION,
    ".github/workflows/shared.yml": REUSABLE,
    ".github/workflows/manual.yml": DISPATCHED,
  });
  const problems = yield* checkOptionalInputs(root);

  expect(
    pipe(
      sortProblems(problems),
      Arr.map(
        (problem) =>
          `${repositoryFiles.relative(root, problem.file)}:${String(problem.line)} ${problem.rule}`,
      ),
    ),
  ).toStrictEqual([
    ".github/actions/setup/action.yml:5 optional-input",
    ".github/workflows/shared.yml:7 optional-input",
    ".github/workflows/shared.yml:11 optional-input",
  ]);
});

layer(Layer.mergeAll(fixtureLayer, nodeServicesLayer))("optional inputs", (it) => {
  it.effect(
    "flags the inputs and secrets of actions and reusable workflows that are not required",
    () => flagsEveryInputThatIsNotRequired,
  );
});
