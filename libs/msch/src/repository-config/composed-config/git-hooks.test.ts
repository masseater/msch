import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as Arr, pipe } from "effect";
import { constantFrom, record } from "fast-check";

import { gitHooksOf } from "./git-hooks.ts";
import type { GitHooksSection } from "./git-hooks.ts";

/** @hime5 msch.test.git-hooks.runs */
const RUNS = 100;

/** @hime5 msch.test.git-hooks.seed */
const SEED = 1;

/** @hime5 msch.test.git-hooks.hook-names */
const HOOK_NAMES = [
  "pre-commit",
  "commit-msg",
  "pre-push",
  "post-checkout",
  "post-merge",
  "post-rewrite",
] as const;

/** @hime5 msch.test.git-hooks.expected */
const EXPECTED: Readonly<Record<(typeof HOOK_NAMES)[number], readonly string[]>> = {
  "pre-commit": ["vp staged", "vp exec msch --staged"],
  "commit-msg": ['vp exec msch --commit-msg "$1"'],
  "pre-push": ["vp exec msch --pre-push", "vp exec msch verify verify"],
  "post-checkout": ['[ "$3" = 0 ] || vp install'],
  "post-merge": ["vp install"],
  "post-rewrite": ["vp install"],
};

/** @hime5 msch.test.git-hooks.custom */
const CUSTOM = "vp exec custom-hook";

/** @hime5 msch.test.git-hooks.wrapped-push */
const WRAPPED_PUSH = "GOMEMLIMIT=4GiB vp exec msch verify ci";

/** @hime5 msch.test.git-hooks.flagged-push */
const FLAGGED_PUSH = "vp exec msch verify --no-history ci";

/** @hime5 msch.test.git-hooks.pushed */
const PUSHED = "vp exec msch --pre-push";

/** @hime5 msch.test.git-hooks.tasks */
const TASKS = {
  ci: { command: [], dependsOn: ["gate", "test"] },
  gate: { command: [], dependsOn: ["verify"] },
};

const observedAt = (observations: readonly Observation[], checkpoint: string): unknown => {
  for (const entry of observations) {
    if (entry.checkpoint === checkpoint) {
      return entry.value;
    }
  }
  return { missingCheckpoint: checkpoint };
};

const checkResult = (
  observations: readonly Observation[],
  law: string,
  expected: unknown,
): Verdict => differs("result", law, observedAt(observations, "result"), expected) ?? pass;

const commandsIn = (hooks: GitHooksSection): readonly (readonly string[])[] =>
  pipe(
    HOOK_NAMES,
    Arr.map((name) => hooks[name] ?? []),
  );

oracleProperty({
  id: "msch.git-hooks.keeps-built-commands",
  owns: ["src/repository-config/composed-config/git-hooks.ts#gitHooksOf"],
  law: {
    statement:
      "gitHooksOf keeps every command msch puts in a hook: a given command that runs a built one, by ending in it or by running a task that depends on its task, takes its place, a command given twice runs once, and any other given command runs after the built ones, while the hooks that are not given stay as built.",
    authority: "libs/msch/AGENTS.md",
    limits: "Evaluated over the six hooks that msch fills.",
  },
  histories: {
    arbitrary: record({ hook: constantFrom(...HOOK_NAMES) }),
    runs: RUNS,
    fixedSeeds: [SEED],
  },
  model: (plan) => ({
    appended: pipe(
      HOOK_NAMES,
      Arr.map((name) =>
        Arr.appendAll(
          EXPECTED[name],
          Arr.filter([CUSTOM], () => name === plan.hook),
        ),
      ),
    ),
    repeated: pipe(
      HOOK_NAMES,
      Arr.map((name) => EXPECTED[name]),
    ),
    wrapped: [PUSHED, WRAPPED_PUSH],
    flagged: [PUSHED, FLAGGED_PUSH],
  }),
  driver: (plan, observe) => {
    observe("result", {
      appended: commandsIn(gitHooksOf(TASKS, EXPECTED, { [plan.hook]: [CUSTOM] })),
      repeated: commandsIn(gitHooksOf(TASKS, EXPECTED, { [plan.hook]: [...EXPECTED[plan.hook]] })),
      wrapped: gitHooksOf(TASKS, EXPECTED, { "pre-push": [WRAPPED_PUSH] })["pre-push"],
      flagged: gitHooksOf(TASKS, EXPECTED, { "pre-push": [FLAGGED_PUSH] })["pre-push"],
    });
  },
  check: (_plan, observations, expected) =>
    checkResult(observations, "built hook commands under given ones", expected),
});
