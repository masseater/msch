import { layer as nodeServicesLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { Effect, Layer } from "effect";
import { expect } from "vite-plus/test";

import {
  directoryWith,
  fixtureLayer,
  gitRepositoryWith,
} from "#/shared/lib/repository.test.support.ts";

import {
  A_READS,
  B_READS,
  REPOSITORY,
  describeProblems,
  judgedWith,
  judgesOf,
} from "./judge-repository.test.support.ts";

const AGENT_PAIRS = 2;

const expectBothReads = (reads: readonly unknown[]): void => {
  expect(reads).toHaveLength(AGENT_PAIRS);
  expect(reads).toContainEqual(A_READS);
  expect(reads).toContainEqual(B_READS);
};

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
