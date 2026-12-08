import { Array as Arr, pipe } from "effect";

import type { AgentFinding, Hypothesis } from "./answers.ts";
import type { Document, RepositoryContext, SkillSummary } from "./context.ts";
import type { Viewpoint } from "./viewpoints.ts";

const lines = (parts: readonly string[]): string => Arr.join(parts, "\n");

const listOf = (names: readonly string[]): string =>
  pipe(
    names,
    Arr.map((name) => `- ${name}`),
    lines,
  );

const documentOf = ({ name, text }: Document): string =>
  lines([`<file path="${name}">`, text, "</file>"]);

const documentsOf = (documents: readonly Document[]): string =>
  pipe(documents, Arr.map(documentOf), lines);

const skillsOf = (skills: readonly SkillSummary[]): string =>
  pipe(
    skills,
    Arr.map(({ name, description }) => `- ${name}: ${description}`),
    lines,
  );

const contextOf = (context: RepositoryContext): string =>
  lines([
    "The working directory is the root of a git repository. Read any file you need; git log, git show and git blame give its history.",
    "The index skill, which states the ideal state of the repository and which skills apply when:",
    documentsOf(context.indexSkills),
    "Instructions for agents:",
    documentsOf(context.agentDocs),
    "Skills the repository loads:",
    skillsOf(context.skills),
  ]);

const findingList = (findings: readonly AgentFinding[]): string =>
  pipe(
    findings,
    Arr.map(({ file, problem }) => `- ${file}: ${problem}`),
    lines,
  );

const hypothesisList = (hypotheses: readonly Hypothesis[]): string =>
  pipe(
    hypotheses,
    Arr.map(({ question }) => `- ${question}`),
    lines,
  );

/** @internal */
export const planPrompt = (input: {
  readonly context: RepositoryContext;
  readonly viewpoint: Viewpoint;
  readonly asked: readonly Hypothesis[];
  readonly found: readonly AgentFinding[];
}): string =>
  lines([
    "You plan an investigation of a repository by a team of agents. You do not investigate yourself.",
    contextOf(input.context),
    "Recent commits, newest first, each with the files it changed:",
    input.context.history,
    `Viewpoint: ${input.viewpoint.focus}`,
    "Questions already investigated:",
    hypothesisList(input.asked),
    "Problems already found:",
    findingList(input.found),
    "Read enough of the repository to know where problems may hide.",
    "Return every new question worth one investigator, each about one suspected problem under the viewpoint, with the paths the investigator should start from.",
    "Follow up on the problems already found: ask where the same cause shows up elsewhere and what made it possible.",
    "Do not repeat a question already investigated. Return no questions when nothing worth investigating is left.",
  ]);

/** @internal */
export const investigatePrompt = (input: {
  readonly context: RepositoryContext;
  readonly viewpoint: Viewpoint;
  readonly hypothesis: Hypothesis;
}): string =>
  lines([
    "You investigate one question about a repository.",
    contextOf(input.context),
    `Viewpoint: ${input.viewpoint.focus}`,
    `Question: ${input.hypothesis.question}`,
    "Start from:",
    listOf(input.hypothesis.paths),
    "Read the files and the history you need to answer it, and follow what you find beyond these paths.",
    "Return each problem you confirmed. file is the path from the repository root. quote is text copied exactly from that file that shows the problem, without paraphrase. evidence says what you read that proves it. fix says the change that removes the cause, not a patch on the symptom.",
    "check is the static check that would catch the problem from the files alone, in one sentence, when one can decide it with certainty. Leave check empty otherwise.",
    "Return no findings when the suspicion turned out wrong.",
  ]);

/** @internal */
export const rebutPrompt = (input: {
  readonly context: RepositoryContext;
  readonly finding: AgentFinding;
}): string =>
  lines([
    "Another agent reported a problem in a repository. Try to refute it.",
    contextOf(input.context),
    `File: ${input.finding.file}`,
    `Quoted text: ${input.finding.quote}`,
    `Problem: ${input.finding.problem}`,
    `Evidence: ${input.finding.evidence}`,
    `Proposed fix: ${input.finding.fix}`,
    "Read the file, the rules it is measured against and anything that could justify it, such as a rule that allows it, a check that already catches it or a reason written next to it.",
    "Set upheld to false when the report is wrong, already handled or not worth changing, and true only when it survives every attempt. Give the reason in one sentence.",
  ]);
