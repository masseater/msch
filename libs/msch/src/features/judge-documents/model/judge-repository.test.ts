import { layer as nodeServicesLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import {
  directoryWith,
  fixtureLayer,
  gitRepositoryWith,
} from "@r_masseater/repo-kit/repository-fixtures";
import { Effect, Layer } from "effect";
import { expect } from "vite-plus/test";

import {
  A_READS,
  B_READS,
  REPOSITORY,
  describeProblems,
  judgedWith,
  judgesOf,
} from "./judge-repository.test.support.ts";

/**
 * Count of agent reads one judging run makes on the fixture repository.
 * @hime5 msch.test.judge-repository.agent-pairs
 */
const AGENT_PAIRS = 2;

/** Asserts the agent received both expected sets of context files. */
const expectBothReads = (reads: readonly unknown[]): void => {
  expect(reads).toHaveLength(AGENT_PAIRS);
  expect(reads).toContainEqual(A_READS);
  expect(reads).toContainEqual(B_READS);
};

/**
 * Checks that verdicts and undecided targets become problem lines and context files reach the
 * agent.
 * @hime5 msch.test.judge-repository.reports-verdicts-as-problems
 */
const reportsVerdictsAsProblems = Effect.gen(function* reportsVerdictsAsProblems() {
  const root = yield* gitRepositoryWith(REPOSITORY);
  const cache = yield* directoryWith({});
  const judges = yield* judgesOf;
  const problems = yield* judgedWith({ root, cache, judges });
  const lines = yield* describeProblems({ root, problems });

  expect(lines).toStrictEqual([
    "AGENTS.md:3 agents-no-task-record Do not record finished work. It records work. Quoted: Done: moved the parser.",
    "skills/a/SKILL.md:1 judge-unknown Could not decide skill-restates-skill. no answer",
    "skills/b/SKILL.md:1 judge-unknown Could not decide skill-restates-skill. no answer",
  ]);

  const reads = yield* judges.read;
  expectBothReads(reads);
});

/**
 * Checks that a second run reuses cached verdicts instead of asking again.
 * @hime5 msch.test.judge-repository.skips-what-is-cached
 */
const skipsWhatIsCached = Effect.gen(function* skipsWhatIsCached() {
  const root = yield* gitRepositoryWith(REPOSITORY);
  const cache = yield* directoryWith({});
  const judges = yield* judgesOf;
  yield* judgedWith({ root, cache, judges });
  yield* judgedWith({ root, cache, judges });
  const decisions = yield* judges.decided;
  const reads = yield* judges.read;

  expect(decisions).toStrictEqual(["AGENTS.md"]);
  expect(reads).toHaveLength(AGENT_PAIRS + AGENT_PAIRS);
});

/**
 * Checks that editing the judged text invalidates its cached verdict.
 * @hime5 msch.test.judge-repository.asks-again-when-text-changes
 */
const asksAgainWhenTheTextChanges = Effect.gen(function* asksAgainWhenTheTextChanges() {
  const root = yield* gitRepositoryWith(REPOSITORY);
  const cache = yield* directoryWith({});
  const judges = yield* judgesOf;
  yield* judgedWith({ root, cache, judges });
  const changed = yield* gitRepositoryWith({
    ...REPOSITORY,
    "AGENTS.md": "# Rules\n\nDone: moved the parser again.\n",
  });
  yield* judgedWith({ root: changed, cache, judges });
  const decisions = yield* judges.decided;

  expect(decisions).toStrictEqual(["AGENTS.md", "AGENTS.md"]);
});

/**
 * Checks that editing a context file makes the agent read again.
 * @hime5 msch.test.judge-repository.asks-again-when-context-changes
 */
const asksAgainWhenAContextFileChanges = Effect.gen(function* asksAgainWhenAContextFileChanges() {
  const root = yield* gitRepositoryWith(REPOSITORY);
  const cache = yield* directoryWith({});
  const judges = yield* judgesOf;
  yield* judgedWith({ root, cache, judges });
  yield* judges.forgetReads;
  const changed = yield* gitRepositoryWith({
    ...REPOSITORY,
    "skills/b/SKILL.md": "# B\n\nAlways run the check twice.\n",
  });
  yield* judgedWith({ root: changed, cache, judges });
  const reads = yield* judges.read;
  expectBothReads(reads);
});

layer(Layer.merge(fixtureLayer, nodeServicesLayer))("judgeRepository", (it) => {
  it.effect(
    "reports verdicts as problems and hands context files to the agent",
    () => reportsVerdictsAsProblems,
  );

  it.effect("does not judge again what a verdict is cached for", () => skipsWhatIsCached);

  it.effect("judges again when the target text changes", () => asksAgainWhenTheTextChanges);

  it.effect("judges again when a context file changes", () => asksAgainWhenAContextFileChanges);
});
