import { problemAtPosition, problemInFile } from "@r_masseater/repo-kit/problem";
import type { Problem } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

import { cacheKeyOf, readCached, writeCached } from "./judge-cache.ts";
import { isAgentInput, isDecisionInput } from "./judge-input.ts";
import type { AgentInput, DecisionInput, JudgeInput } from "./judge-input.ts";
import { judgeInputs } from "./judge-pairs.ts";
import type { JudgeRule } from "./judge-rule.ts";
import type { Judge } from "./judge.ts";
import type { Verdict } from "./verdict.ts";

/** @hime5 msch.judge-repository.agent-concurrency How many agent judgments run at once, kept low to limit load on the model. */
const AGENT_CONCURRENCY = 4;

/** @hime5 msch.judge-repository.sequential Runs decision judgments one after another. */
const SEQUENTIAL = 1;

/** @hime5 msch.judge-repository.first-column Column a violation is reported at, since a verdict names only its line. */
const FIRST_COLUMN = 1;

/** @hime5 msch.judge-repository.quote-start Offset the quoted text of a violation is cut from. */
const QUOTE_START = 0;

/** @hime5 msch.judge-repository.quote-limit Longest quote shown in a finding, so a long passage stays readable on one line. */
const QUOTE_LIMIT = 160;

/** @hime5 msch.judge-repository.whitespace Runs of spaces and line breaks collapsed into one space when a quote is shown. */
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
  <Input extends JudgeInput, Requirements>(directory: string, judge: Judge<Input, Requirements>) =>
  (input: Input): Effect.Effect<Verdict, never, Requirements | RepositoryFiles> =>
    Effect.gen(function* cached() {
      const key = yield* cacheKeyOf(input, judge.identity);
      const hit = yield* readCached(directory, key);
      if (Option.isSome(hit)) {
        return hit.value;
      }
      const verdict = yield* judge.judge(input);
      yield* writeCached(directory, { key, verdict });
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
export const judgeRepository = Effect.fn("judgeRepository")(function* judgeRepository<Requirements>(
  root: string,
  setup: JudgeSetup<Requirements>,
) {
  const files = yield* RepositoryFiles;
  const inputs = yield* judgeInputs(root, setup.rules);
  const decisions = pipe(inputs, Arr.filter(isDecisionInput));
  const agents = pipe(inputs, Arr.filter(isAgentInput));
  const decided = yield* Effect.forEach(decisions, cachedBy(setup.cacheDirectory, setup.decision), {
    concurrency: SEQUENTIAL,
  });
  const reasoned = yield* Effect.forEach(agents, cachedBy(setup.cacheDirectory, setup.agent), {
    concurrency: AGENT_CONCURRENCY,
  });
  const answered: readonly JudgeInput[] = [...decisions, ...agents];
  return pipe(
    Arr.zip(answered, [...decided, ...reasoned]),
    Arr.map(([input, verdict]) =>
      problemOf(files.join(root, input.target.name), { input, verdict }),
    ),
    Arr.getSomes,
  );
});
