import { Array as Arr, Effect, Ref, pipe } from "effect";

import type { Problem } from "#/shared/lib/problem.ts";
import { RepositoryFiles } from "#/shared/lib/repository-files.ts";

import type { AgentInput, DecisionInput } from "./judge-input.ts";
import { judgeRepository } from "./judge-repository.ts";
import type { AgentJudgeRule, DecisionJudgeRule } from "./judge-rule.ts";
import type { Judge } from "./judge.ts";
import type { Verdict } from "./verdict.ts";

const VIOLATION_LINE = 3;

export const decisionRule: DecisionJudgeRule = {
  kind: "decision",
  id: "agents-no-task-record",
  files: ["**/AGENTS.md"],
  question: "Does it record finished work?",
  message: "Do not record finished work.",
  cutoff: 0.8,
};

export const agentRule: AgentJudgeRule = {
  kind: "agent",
  id: "skill-restates-skill",
  files: ["**/skills/*/SKILL.md"],
  context: ["../*/SKILL.md", "./**/*.md"],
  question: "Does it restate another skill?",
  message: "Keep each rule in one skill.",
};

export const REPOSITORY: Readonly<Record<string, string>> = {
  "AGENTS.md": "# Rules\n\nDone: moved the parser.\n",
  "skills/a/SKILL.md": "# A\n\nAlways run the check.\n",
  "skills/a/usecases/run.md": "# Run\n",
  "skills/b/SKILL.md": "# B\n\nAlways run the check.\n",
};

export const A_READS = ["skills/a/SKILL.md", "skills/a/usecases/run.md", "skills/b/SKILL.md"];
export const B_READS = ["skills/b/SKILL.md", "skills/a/SKILL.md"];

const violation: Verdict = {
  status: "violation",
  line: VIOLATION_LINE,
  quote: "Done: moved the parser.",
  reason: "It records work.",
};

const undecided: Verdict = { status: "unknown", reason: "no answer" };

export interface Judges {
  readonly decision: Judge<DecisionInput, never>;
  readonly agent: Judge<AgentInput, never>;
  readonly decided: Effect.Effect<readonly string[]>;
  readonly read: Effect.Effect<readonly (readonly string[])[]>;
  readonly forgetReads: Effect.Effect<void>;
}

export const judgesOf = Effect.gen(function* judgesOf() {
  const decisions = yield* Ref.make<readonly string[]>([]);
  const agents = yield* Ref.make<readonly (readonly string[])[]>([]);
  return {
    decision: {
      identity: { model: "decision-model", promptVersion: 1 },
      judge: ({ target }): Effect.Effect<Verdict> =>
        Ref.update(decisions, (seen) => [...seen, target.name]).pipe(Effect.as(violation)),
    },
    agent: {
      identity: { model: "agent-model", promptVersion: 1 },
      judge: ({ target, context }): Effect.Effect<Verdict> =>
        Ref.update(agents, (seen) => [
          ...seen,
          [
            target.name,
            ...pipe(
              context,
              Arr.map(({ name }) => name),
            ),
          ],
        ]).pipe(Effect.as(undecided)),
    },
    decided: Ref.get(decisions),
    read: Ref.get(agents),
    forgetReads: Ref.set(agents, []),
  } satisfies Judges;
});

export const judgedWith = ({
  root,
  cache,
  judges,
}: {
  readonly root: string;
  readonly cache: string;
  readonly judges: Judges;
}): Effect.Effect<readonly Problem[], never, RepositoryFiles> =>
  judgeRepository(root, {
    cacheDirectory: cache,
    rules: [decisionRule, agentRule],
    decision: judges.decision,
    agent: judges.agent,
  });

export const describeProblems = ({
  root,
  problems,
}: {
  readonly root: string;
  readonly problems: readonly Problem[];
}): Effect.Effect<readonly string[], never, RepositoryFiles> =>
  Effect.gen(function* describing() {
    const files = yield* RepositoryFiles;
    return pipe(
      problems,
      Arr.map(
        (problem) =>
          `${files.relative(root, problem.file)}:${String(problem.line)} ${problem.rule} ${problem.message}`,
      ),
    );
  });
