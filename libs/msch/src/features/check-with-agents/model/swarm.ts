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

/** @hime5 msch.swarm.lead-model Stronger model that plans hypotheses and rebuts findings. */
const LEAD_MODEL = "claude-opus-5-5";

/** @hime5 msch.swarm.investigator-model Cheaper model that investigates each hypothesis in parallel. */
const INVESTIGATOR_MODEL = "claude-sonnet-5-5";

/** @hime5 msch.swarm.max-turns Upper bound on turns an agent may take in one step, so a confused agent cannot run forever. */
const MAX_TURNS = 200;

/** @hime5 msch.swarm.agent-concurrency How many investigations or rebuttals run at once. */
const AGENT_CONCURRENCY = 4;

/** @hime5 msch.swarm.sequential Processes quoted findings and reported problems one at a time. */
const SEQUENTIAL = 1;

/** @hime5 msch.swarm.first-column Position used for a problem's column, and for its line when the quote cannot be found. */
const FIRST_COLUMN = 1;

/** @hime5 msch.swarm.tools Tools an agent can see: reading, searching and shell. */
const TOOLS = ["Read", "Grep", "Glob", "Bash"];

/** @hime5 msch.swarm.allowed-tools Read-only subset agents may use without asking, limiting shell use to git history commands. */
const ALLOWED = [
  "Read",
  "Grep",
  "Glob",
  "Bash(git log:*)",
  "Bash(git show:*)",
  "Bash(git blame:*)",
];

/** @internal */
export interface AgentCheckSetup {
  readonly root: string;
  readonly context: RepositoryContext;
  readonly step: StepSetup;
}

type Found<Value> = Effect.Effect<Value, StepFailed, RepositoryFiles>;

interface Round {
  readonly asked: readonly Hypothesis[];
  readonly found: readonly AgentFinding[];
}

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

const accept = <Answer>(answer: Answer): Effect.Effect<Answer> => Effect.succeed(answer);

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

const findingKey = ({ file, quote }: AgentFinding): string => `${file}\0${quote}`;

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

/** @internal */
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
