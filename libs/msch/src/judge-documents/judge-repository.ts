import { problemAtPosition, problemInFile } from "@r_masseater/repo-kit/problem";
import type { describeFinding } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";
import type { KeyValueStore } from "effect/persistence";

import { cacheKeyOf, readCached, verdictsIn, writeCached } from "./judge-cache.ts";
import { isAgentInput, isDecisionInput } from "./judge-input.ts";
import type { AgentInput, DecisionInput, JudgeInput } from "./judge-input.ts";
import { judgeInputs } from "./judge-pairs.ts";
import type { JudgeRule } from "./judge-rule.ts";
import type { Judge } from "./judge.ts";
import type { Verdict } from "./verdict.ts";

type Problem = Parameters<typeof describeFinding>[0];

/** @hime5 msch.judge-repository.agent-concurrency */
const AGENT_CONCURRENCY = 4;

/** @hime5 msch.judge-repository.sequential */
const SEQUENTIAL = 1;

/** @hime5 msch.judge-repository.first-column */
const FIRST_COLUMN = 1;

/** @hime5 msch.judge-repository.quote-start */
const QUOTE_START = 0;

/** @hime5 msch.judge-repository.quote-limit */
const QUOTE_LIMIT = 160;

/** @hime5 msch.judge-repository.whitespace */
const WHITESPACE = /\s+/gu;

/** @internal */
export interface JudgeSetup<Requirements> {
  readonly cacheDirectory: string;
  readonly rules: readonly JudgeRule[];
  readonly decision: Judge<DecisionInput, Requirements>;
  readonly agent: Judge<AgentInput, Requirements>;
}

const oneLine = (text: string): string =>
  pipe(text, Str.replaceAll(WHITESPACE, " "), Str.trim, Str.slice(QUOTE_START, QUOTE_LIMIT));

const cachedBy =
  <Input extends JudgeInput, Requirements>(judge: Judge<Input, Requirements>) =>
  (
    input: Input,
  ): Effect.Effect<Verdict, never, Requirements | RepositoryFiles | KeyValueStore.KeyValueStore> =>
    Effect.gen(function* cached() {
      const key = yield* cacheKeyOf(input, judge.identity);
      const hit = yield* readCached(key);
      if (Option.isSome(hit)) {
        return hit.value;
      }
      const verdict = yield* judge.judge(input);
      yield* writeCached({ key, verdict });
      return verdict;
    });

const problemOf = (
  file: string,
  { input, verdict }: { readonly input: JudgeInput; readonly verdict: Verdict },
): Option.Option<Problem> => {
  const { rule } = input;
  if (verdict.status === "pass") {
    return Option.none();
  }
  if (verdict.status === "unknown") {
    return Option.some(
      problemInFile("judge-unknown")(file, `Could not decide ${rule.id}. ${verdict.reason}`),
    );
  }
  return Option.some(
    problemAtPosition(rule.id)(
      file,
      { line: verdict.line, column: FIRST_COLUMN },
      `${rule.message} ${verdict.reason} Quoted: ${oneLine(verdict.quote)}`,
    ),
  );
};

/** @internal */
export const judgeRepository = Effect.fn(function* judgeRepository<Requirements>(
  root: string,
  setup: JudgeSetup<Requirements>,
) {
  const files = yield* RepositoryFiles;
  const inputs = yield* judgeInputs(root, setup.rules);
  const decisions = pipe(inputs, Arr.filter(isDecisionInput));
  const agents = pipe(inputs, Arr.filter(isAgentInput));
  const [decided, reasoned] = yield* Effect.all(
    [
      Effect.forEach(decisions, cachedBy(setup.decision), { concurrency: SEQUENTIAL }),
      Effect.forEach(agents, cachedBy(setup.agent), { concurrency: AGENT_CONCURRENCY }),
    ],
    { concurrency: SEQUENTIAL },
  ).pipe(Effect.provide([verdictsIn(setup.cacheDirectory)]), Effect.orDie);
  const answered: readonly JudgeInput[] = [...decisions, ...agents];
  return pipe(
    Arr.zip(answered, [...decided, ...reasoned]),
    Arr.map(([input, verdict]) =>
      problemOf(files.join(root, input.target.name), { input, verdict }),
    ),
    Arr.getSomes,
  );
});
