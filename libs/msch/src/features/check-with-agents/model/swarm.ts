import { problemAtPosition } from "@r_masseater/repo-kit/problem";
import type { Problem } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

import { lineOfQuote } from "#/shared/lib/quote-line.ts";

import { Investigation, Plan, Rebuttal } from "./answers.ts";
import type { AgentFinding, Hypothesis } from "./answers.ts";
import type { RepositoryContext } from "./context.ts";
import { investigatePrompt, planPrompt, rebutPrompt } from "./prompts.ts";
import { runStep } from "./step.ts";
import type { StepFailed, StepRequest, StepSetup } from "./step.ts";
import type { Viewpoint } from "./viewpoints.ts";

/**
 * Stronger model that plans hypotheses and rebuts findings.
 * @hime5 msch.swarm.lead-model
 */
const LEAD_MODEL = "claude-opus-5-5";

/**
 * Cheaper model that investigates each hypothesis in parallel.
 * @hime5 msch.swarm.investigator-model
 */
const INVESTIGATOR_MODEL = "claude-sonnet-5-5";

/**
 * Upper bound on turns an agent may take in one step, so a confused agent cannot run forever.
 * @hime5 msch.swarm.max-turns
 */
const MAX_TURNS = 200;

/**
 * How many investigations or rebuttals run at once.
 * @hime5 msch.swarm.agent-concurrency
 */
const AGENT_CONCURRENCY = 4;

/**
 * Processes quoted findings and reported problems one at a time.
 * @hime5 msch.swarm.sequential
 */
const SEQUENTIAL = 1;

/**
 * Position used for a problem's column, and for its line when the quote cannot be found.
 * @hime5 msch.swarm.first-column
 */
const FIRST_COLUMN = 1;

/**
 * Tools an agent can see: reading, searching and shell.
 * @hime5 msch.swarm.tools
 */
const TOOLS = ["Read", "Grep", "Glob", "Bash"];

/**
 * Read-only subset agents may use without asking, limiting shell use to git history commands.
 * @hime5 msch.swarm.allowed-tools
 */
const ALLOWED = [
  "Read",
  "Grep",
  "Glob",
  "Bash(git log:*)",
  "Bash(git show:*)",
  "Bash(git blame:*)",
];

/**
 * Repository root, its gathered context and the step runner shared by every stage of a review.
 * @internal
 */
export interface AgentCheckSetup {
  readonly root: string;
  readonly context: RepositoryContext;
  readonly step: StepSetup;
}

/** Effect of a review stage that may fail as a step and reads repository files. */
type Found<Value> = Effect.Effect<Value, StepFailed, RepositoryFiles>;

/**
 * Hypotheses already asked and findings already upheld, carried from one planning round to the
 * next.
 */
interface Round {
  readonly asked: readonly Hypothesis[];
  readonly found: readonly AgentFinding[];
}

/** Builds an agent request with the shared tools, effort and turn limit for a prompt and model. */
const requestOf = (
  root: string,
  { prompt, model }: { readonly prompt: string; readonly model: string },
): StepRequest => ({
  directory: root,
  prompt,
  model,
  effort: "high",
  tools: TOOLS,
  allowed: ALLOWED,
  maxTurns: MAX_TURNS,
});

/** Finds the line in the repository file where a finding's quoted text appears. */
const quotedLine =
  (root: string) =>
  (finding: AgentFinding): Effect.Effect<Option.Option<number>, never, RepositoryFiles> =>
    Effect.gen(function* locating() {
      const files = yield* RepositoryFiles;
      const text = yield* files.readFile(files.join(root, finding.file));
      return pipe(
        text,
        Option.flatMap((source) => lineOfQuote({ text: source, quote: finding.quote })),
      );
    });

/**
 * Rejects an investigation whose quotes are not in the named files, telling the agent how to
 * correct them.
 */
const verifyQuotes =
  (root: string) =>
  (
    answer: typeof Investigation.Type,
  ): Effect.Effect<typeof Investigation.Type, string, RepositoryFiles> =>
    Effect.gen(function* verifying() {
      const lines = yield* Effect.forEach(answer.findings, quotedLine(root), {
        concurrency: SEQUENTIAL,
      });
      const missing = pipe(
        Arr.zip(answer.findings, lines),
        Arr.filter(([, line]) => Option.isNone(line)),
        Arr.map(([{ file }]) => file),
      );
      if (Arr.isReadonlyArrayNonEmpty(missing)) {
        return yield* Effect.fail(
          `the quoted text is not in ${Arr.join(missing, ", ")}. Copy quote exactly from the file, and give file as the path from the repository root.`,
        );
      }
      return answer;
    });

/** Verifier that takes any answer as it is. */
const accept = <Answer>(answer: Answer): Effect.Effect<Answer> => Effect.succeed(answer);

/**
 * Asks the lead model for hypotheses worth investigating from a viewpoint, given what was already
 * asked and found.
 */
const plan = (
  setup: AgentCheckSetup,
  input: { readonly viewpoint: Viewpoint } & Round,
): Found<typeof Plan.Type> =>
  runStep(setup.step, {
    stage: `${input.viewpoint.id}-plan`,
    request: requestOf(setup.root, {
      prompt: planPrompt({ context: setup.context, ...input }),
      model: LEAD_MODEL,
    }),
    answer: Plan,
    verify: accept,
  });

/** Has an investigator agent examine one hypothesis and report findings with verified quotes. */
const investigate =
  (setup: AgentCheckSetup, viewpoint: Viewpoint) =>
  (hypothesis: Hypothesis): Found<typeof Investigation.Type> =>
    runStep(setup.step, {
      stage: `${viewpoint.id}-investigate`,
      request: requestOf(setup.root, {
        prompt: investigatePrompt({ context: setup.context, viewpoint, hypothesis }),
        model: INVESTIGATOR_MODEL,
      }),
      answer: Investigation,
      verify: verifyQuotes(setup.root),
    });

/** Asks the lead model to rebut a finding and keeps it only when it is upheld. */
const survives =
  (setup: AgentCheckSetup, viewpoint: Viewpoint) =>
  (finding: AgentFinding): Found<boolean> =>
    runStep(setup.step, {
      stage: `${viewpoint.id}-rebut`,
      request: requestOf(setup.root, {
        prompt: rebutPrompt({ context: setup.context, finding }),
        model: LEAD_MODEL,
      }),
      answer: Rebuttal,
      verify: accept,
    }).pipe(Effect.map(({ upheld }) => upheld));

/** Identity of a finding by file and quote, used to drop duplicates. */
const findingKey = ({ file, quote }: AgentFinding): string => `${file}\0${quote}`;

/** Hypotheses from a plan that were not asked in an earlier round. */
const newQuestions = (
  planned: readonly Hypothesis[],
  asked: readonly Hypothesis[],
): readonly Hypothesis[] =>
  pipe(
    planned,
    Arr.filter(
      (hypothesis) =>
        !pipe(
          asked,
          Arr.some(({ question }) => question === hypothesis.question),
        ),
    ),
  );

/** Findings from investigations that are neither repeated nor already known. */
const newFindings = (
  investigations: readonly (typeof Investigation.Type)[],
  found: readonly AgentFinding[],
): readonly AgentFinding[] => {
  const known = new Set(pipe(found, Arr.map(findingKey)));
  return pipe(
    investigations,
    Arr.flatMap(({ findings }) => findings),
    Arr.dedupeWith((left, right) => findingKey(left) === findingKey(right)),
    Arr.filter((finding) => !known.has(findingKey(finding))),
  );
};

/**
 * Plans, investigates and rebuts repeatedly until a round brings no new question or upheld finding.
 */
const nextRound =
  (setup: AgentCheckSetup, viewpoint: Viewpoint) =>
  ({ asked, found }: Round): Found<readonly AgentFinding[]> =>
    Effect.gen(function* rounding() {
      const planned = yield* plan(setup, { viewpoint, asked, found });
      const questions = newQuestions(planned.hypotheses, asked);
      if (Arr.isReadonlyArrayEmpty(questions)) {
        return found;
      }
      const investigations = yield* Effect.forEach(questions, investigate(setup, viewpoint), {
        concurrency: AGENT_CONCURRENCY,
      });
      const upheld = yield* Effect.filter(
        newFindings(investigations, found),
        survives(setup, viewpoint),
        { concurrency: AGENT_CONCURRENCY },
      );
      if (Arr.isReadonlyArrayEmpty(upheld)) {
        return found;
      }
      return yield* nextRound(
        setup,
        viewpoint,
      )({
        asked: [...asked, ...questions],
        found: [...found, ...upheld],
      });
    });

/**
 * Problem text for a finding, followed by its fix and the static check that could catch it, when
 * given.
 */
const messageOf = ({ problem, fix, check }: AgentFinding): string =>
  pipe(
    [
      problem,
      `Fix: ${fix}`,
      ...pipe(
        Option.liftPredicate(check, Str.isNonEmpty),
        Option.map((text) => `Static check: ${text}`),
        Option.toArray,
      ),
    ],
    Arr.join(" "),
  );

/** Reports a finding as a problem at the line of its quote under the viewpoint's rule. */
const problemOf =
  (setup: AgentCheckSetup, viewpoint: Viewpoint) =>
  (finding: AgentFinding): Effect.Effect<Problem, never, RepositoryFiles> =>
    Effect.gen(function* reporting() {
      const files = yield* RepositoryFiles;
      const line = yield* quotedLine(setup.root)(finding);
      return problemAtPosition(viewpoint.id)(
        files.join(setup.root, finding.file),
        { line: Option.getOrElse(line, () => FIRST_COLUMN), column: FIRST_COLUMN },
        messageOf(finding),
      );
    });

/**
 * Runs the whole plan, investigate and rebut loop for one viewpoint and reports what survives.
 * @internal
 */
export const investigateViewpoint =
  (viewpoint: Viewpoint) =>
  (setup: AgentCheckSetup): Effect.Effect<readonly Problem[], StepFailed, RepositoryFiles> =>
    nextRound(
      setup,
      viewpoint,
    )({ asked: [], found: [] }).pipe(
      Effect.flatMap((findings) =>
        Effect.forEach(findings, problemOf(setup, viewpoint), { concurrency: SEQUENTIAL }),
      ),
    );
