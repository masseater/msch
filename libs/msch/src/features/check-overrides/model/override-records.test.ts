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

/** @hime5 msch.test.override-records.lockfile Lockfile whose change must make the override check run again. */
const LOCKFILE = "pnpm-lock.yaml";

/** @hime5 msch.test.override-records.inputs Files whose contents decide whether a recorded pass still holds. */
const INPUTS = ["package.json", LOCKFILE] as const;

/** @hime5 msch.test.override-records.sources Starting contents of the fixture repository's manifest and lockfile. */
const SOURCES = { "package.json": "{}", [LOCKFILE]: "lockfileVersion: '9.0'\n" };

/** @hime5 msch.test.override-records.clean Result of a check run that found nothing. */
const CLEAN: readonly Problem[] = [];

/** @hime5 msch.test.override-records.never Starting count of check runs. */
const NEVER = 0;

/** @hime5 msch.test.override-records.once Expected runs when the second call reuses the recorded pass, and the step by which each run raises the count. */
const ONCE = 1;

/** @hime5 msch.test.override-records.twice Expected runs when the recorded pass cannot be reused. */
const TWICE = 2;

const problemIn = (root: string): Problem => ({
  file: `${root}/pnpm-workspace.yaml`,
  line: 1,
  column: 1,
  rule: "unused-override",
  message: "Remove it.",
});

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

const rewriteLockfile = Effect.fn("rewriteLockfile")(function* rewriteLockfile(root: string) {
  const fixtures = yield* FixtureFiles;
  const files = yield* RepositoryFiles;
  yield* fixtures.writeFile(files.join(root, LOCKFILE), "lockfileVersion: '9.1'\n");
});

/** @hime5 msch.test.override-records.skips-the-check-after-a-pass Checks that a clean result is reused when the inputs did not change. */
const skipsTheCheckAfterAPass = Effect.gen(function* skipsTheCheckAfterAPass() {
  const result = yield* runsAfter(
    () => CLEAN,
    () => Effect.void,
  );

  expect(result).toStrictEqual({ first: CLEAN, second: CLEAN, runs: ONCE });
});

/** @hime5 msch.test.override-records.runs-again-when-an-input-changes Checks that editing the lockfile makes the check run again. */
const runsAgainWhenAnInputChanges = Effect.gen(function* runsAgainWhenAnInputChanges() {
  const result = yield* runsAfter(() => CLEAN, rewriteLockfile);

  expect(result.runs).toBe(TWICE);
});

/** @hime5 msch.test.override-records.runs-again-after-problems Checks that findings are never recorded as a pass, so the check runs again and returns the same findings. */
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
