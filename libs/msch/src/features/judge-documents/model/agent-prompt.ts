import { Array as Arr, Schema, pipe } from "effect";

import type { AgentInput } from "./judge-input.ts";

/** @internal */
export const AgentAnswer = Schema.Struct({
  verdict: Schema.Literals(["violation", "pass", "unknown"]),
  quote: Schema.String,
  reason: Schema.String,
});

/** @hime5 msch.agent-prompt.agent-schema JSON schema handed to the agent so its output follows the expected answer shape. @internal */
export const AGENT_SCHEMA = Schema.toJsonSchemaDocument(AgentAnswer).schema;

/** @hime5 msch.agent-prompt.agent-prompt-version Revision of the judging prompt, part of the judge identity so cached verdicts expire when it changes. @internal */
export const AGENT_PROMPT_VERSION = 1;

const listOf = (names: readonly string[]): string =>
  pipe(
    names,
    Arr.map((name) => `- ${name}`),
    Arr.join("\n"),
  );

const readableNames = (context: AgentInput["context"]): readonly string[] =>
  pipe(
    context,
    Arr.map(({ name }) => name),
  );

/** @internal */
export const promptOf = ({ rule, target, context }: AgentInput): string =>
  pipe(
    [
      "Judge one rule against one file. The working directory holds only the files you may read.",
      `Rule: ${rule.question}`,
      `Target file: ${target.name}`,
      "Other readable files:",
      listOf(readableNames(context)),
      "Read the target file, and read the other files when the rule needs them.",
      'Answer "violation" only when the target file breaks the rule, "pass" when it does not, and "unknown" when these files do not let you decide.',
      "For a violation, copy the offending text from the target file exactly as written into quote, without paraphrase and without added or removed characters. Leave quote empty otherwise.",
      "Give the reason in one sentence.",
    ],
    Arr.join("\n"),
  );
