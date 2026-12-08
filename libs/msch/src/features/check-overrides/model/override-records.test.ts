import { layer } from "@effect/vitest";
import type { Problem } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import {
  FixtureFiles,
  directoryWith,
  fixtureLayer,
} from "@r_masseater/repo-kit/repository-fixtures";
import { Effect, Ref } from "effect";
import { expect } from "vite-plus/test";

import { unlessPassed } from "./override-records.ts";

/**
 * Lockfile whose change must make the override check run again.
 * @hime5 msch.test.override-records.lockfile
 */
const LOCKFILE = "pnpm-lock.yaml";

/**
 * Files whose contents decide whether a recorded pass still holds.
 * @hime5 msch.test.override-records.inputs
 */
const INPUTS = ["package.json", LOCKFILE] as const;

/**
 * Starting contents of the fixture repository's manifest and lockfile.
 * @hime5 msch.test.override-records.sources
 */
const SOURCES = { "package.json": "{}", [LOCKFILE]: "lockfileVersion: '9.0'\n" };

/**
 * Result of a check run that found nothing.
 * @hime5 msch.test.override-records.clean
 */
const CLEAN: readonly Problem[] = [];

/**
 * Starting count of check runs.
 * @hime5 msch.test.override-records.never
 */
const NEVER = 0;

/**
 * Expected runs when the second call reuses the recorded pass, and the step by which each run
 * raises the count.
 * @hime5 msch.test.override-records.once
 */
const ONCE = 1;

/**
 * Expected runs when the recorded pass cannot be reused.
 * @hime5 msch.test.override-records.twice
 */
const TWICE = 2;

/** Builds an unused-override finding in the workspace file of a fixture repository. */
const problemIn = (root: string): Problem => ({
  file: `${root}/pnpm-workspace.yaml`,
  line: 1,
  column: 1,
  rule: "unused-override",
  message: "Remove it.",
});

/**
 * Calls the recorded check twice with a step in between and reports both results and how many times
 * the check really ran.
 */
const runsAfter = Effect.fn("runsAfter")(function* runsAfter(
  found: (root: string) => readonly Problem[],
  between: (root: string) => Effect.Effect<void, never, FixtureFiles | RepositoryFiles>,
) {
  const root = yield* directoryWith(SOURCES);
  const runs = yield* Ref.make(NEVER);
  const check = Ref.update(runs, (count) => count + ONCE).pipe(Effect.as(found(root)));
  const first = yield* unlessPassed(root, INPUTS, check);
  yield* between(root);
  const second = yield* unlessPassed(root, INPUTS, check);
  return { first, second, runs: yield* Ref.get(runs) };
});

/** Changes the fixture lockfile so the inputs of the check no longer match the recorded pass. */
const rewriteLockfile = Effect.fn("rewriteLockfile")(function* rewriteLockfile(root: string) {
  const fixtures = yield* FixtureFiles;
  const files = yield* RepositoryFiles;
  yield* fixtures.writeFile(files.join(root, LOCKFILE), "lockfileVersion: '9.1'\n");
});

/**
 * Checks that a clean result is reused when the inputs did not change.
 * @hime5 msch.test.override-records.skips-the-check-after-a-pass
 */
const skipsTheCheckAfterAPass = Effect.gen(function* skipsTheCheckAfterAPass() {
  const result = yield* runsAfter(
    () => CLEAN,
    () => Effect.void,
  );

  expect(result).toStrictEqual({ first: CLEAN, second: CLEAN, runs: ONCE });
});

/**
 * Checks that editing the lockfile makes the check run again.
 * @hime5 msch.test.override-records.runs-again-when-an-input-changes
 */
const runsAgainWhenAnInputChanges = Effect.gen(function* runsAgainWhenAnInputChanges() {
  const result = yield* runsAfter(() => CLEAN, rewriteLockfile);

  expect(result.runs).toBe(TWICE);
});

/**
 * Checks that findings are never recorded as a pass, so the check runs again and returns the same
 * findings.
 * @hime5 msch.test.override-records.runs-again-after-problems
 */
const runsAgainAfterProblems = Effect.gen(function* runsAgainAfterProblems() {
  const result = yield* runsAfter(
    (root) => [problemIn(root)],
    () => Effect.void,
  );

  expect(result.runs).toBe(TWICE);
  expect(result.second).toStrictEqual(result.first);
});

layer(fixtureLayer)("override pass records", (it) => {
  it.effect("skips the check after it passed with the same inputs", () => skipsTheCheckAfterAPass);

  it.effect("runs the check again when an input changes", () => runsAgainWhenAnInputChanges);

  it.effect("runs the check again after it found problems", () => runsAgainAfterProblems);
});
