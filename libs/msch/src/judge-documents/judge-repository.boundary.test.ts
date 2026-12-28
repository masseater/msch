import { layer as nodeServicesLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import type { describeFinding } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import {
  directoryWith,
  fixtureLayer,
  gitRepositoryWith,
} from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Layer, Ref, pipe } from "effect";
import { expect } from "vite-plus/test";

import { judgeRepository } from "./judge-repository.ts";
import type { AgentJudgeRule } from "./judge-rule.ts";
import type { Verdict } from "./verdict.ts";

type Problem = Parameters<typeof describeFinding>[0];

/** @hime5 msch.test.judge-repository.agent-rule */
const agentRule: AgentJudgeRule = {
  kind: "agent",
  id: "skill-restates-skill",
  files: ["**/skills/*/SKILL.md"],
  context: ["../*/SKILL.md", "./**/*.md"],
  question: "Does it restate another skill?",
  message: "Keep each rule in one skill.",
};

/** @hime5 msch.test.judge-repository.repository */
const REPOSITORY: Readonly<Record<string, string>> = {
  "skills/a/SKILL.md": "# A\n\nAlways run the check.\n",
  "skills/a/usecases/run.md": "# Run\n",
  "skills/b/SKILL.md": "# B\n\nAlways run the check.\n",
};

/** @hime5 msch.test.judge-repository.a-reads */
const A_READS = ["skills/a/SKILL.md", "skills/a/usecases/run.md", "skills/b/SKILL.md"];

/** @hime5 msch.test.judge-repository.b-reads */
const B_READS = ["skills/b/SKILL.md", "skills/a/SKILL.md"];

/** @hime5 msch.test.judge-repository.undecided */
const undecided: Verdict = { status: "unknown", reason: "no answer" };

/** @hime5 msch.test.judge-repository.judges-of */
const judgesOf = Effect.gen(function* judgesOf() {
  const agents = yield* Ref.make<readonly (readonly string[])[]>([]);
  return {
    agent: {
      identity: { model: "agent-model", promptVersion: 1 },
      judge: ({
        target,
        context,
      }: {
        readonly target: { readonly name: string };
        readonly context: readonly { readonly name: string }[];
      }): Effect.Effect<Verdict> =>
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
    read: Ref.get(agents),
    forgetReads: Ref.set(agents, []),
  };
});

/** @hime5 msch.test.judge-repository.judges */
interface Judges {
  readonly agent: {
    readonly identity: { readonly model: string; readonly promptVersion: number };
    readonly judge: (input: {
      readonly target: { readonly name: string };
      readonly context: readonly { readonly name: string }[];
    }) => Effect.Effect<Verdict>;
  };
  readonly read: Effect.Effect<readonly (readonly string[])[]>;
  readonly forgetReads: Effect.Effect<void>;
}

const judgedWith = ({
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
    rules: [agentRule],
    agent: judges.agent,
  });

const describeProblems = ({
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

/** @hime5 msch.test.judge-repository.agent-pairs */
const AGENT_PAIRS = 2;

const expectBothReads = (reads: readonly unknown[]): void => {
  expect(reads).toHaveLength(AGENT_PAIRS);
  expect(reads).toContainEqual(A_READS);
  expect(reads).toContainEqual(B_READS);
};

/** @hime5 msch.test.judge-repository.reports-verdicts-as-problems */
const reportsVerdictsAsProblems = Effect.gen(function* reportsVerdictsAsProblems() {
  const root = yield* gitRepositoryWith(REPOSITORY);
  const cache = yield* directoryWith({});
  const judges = yield* judgesOf;
  const problems = yield* judgedWith({ root, cache, judges });
  const lines = yield* describeProblems({ root, problems });

  expect(lines).toStrictEqual([
    "skills/a/SKILL.md:1 judge-unknown Could not decide skill-restates-skill. no answer",
    "skills/b/SKILL.md:1 judge-unknown Could not decide skill-restates-skill. no answer",
  ]);

  const reads = yield* judges.read;
  expectBothReads(reads);
});

/** @hime5 msch.test.judge-repository.skips-what-is-cached */
const skipsWhatIsCached = Effect.gen(function* skipsWhatIsCached() {
  const root = yield* gitRepositoryWith(REPOSITORY);
  const cache = yield* directoryWith({});
  const judges = yield* judgesOf;
  yield* judgedWith({ root, cache, judges });
  yield* judgedWith({ root, cache, judges });
  const reads = yield* judges.read;

  expect(reads).toHaveLength(AGENT_PAIRS + AGENT_PAIRS);
});

/** @hime5 msch.test.judge-repository.asks-again-when-context-changes */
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

  it.effect("retries undecided verdicts on the next run", () => skipsWhatIsCached);

  it.effect("judges again when a context file changes", () => asksAgainWhenAContextFileChanges);
});
