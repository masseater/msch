import type { AgentQuery } from "@r_masseater/node-repo/agent-query";
import { Effect, FileSystem, Option, Path, Schema } from "effect";

import { lineOfQuote } from "#/shared/lib/quote-line.ts";

import { AGENT_PROMPT_VERSION, AGENT_SCHEMA, AgentAnswer, promptOf } from "./agent-prompt.ts";
import type { AgentInput, JudgedFile } from "./judge-input.ts";
import type { Judge } from "./judge.ts";
import { unknownBecause } from "./verdict.ts";
import type { Verdict } from "./verdict.ts";

/** @hime5 msch.agent-judge.agent-model Claude model that judges a document rule, also recorded in the judge identity for caching. */
const AGENT_MODEL = "claude-sonnet-5-5";

/** @hime5 msch.agent-judge.agent-effort Reasoning effort requested from the judging agent. */
const AGENT_EFFORT = "medium";

/** @hime5 msch.agent-judge.agent-tools Read-only tools the judging agent may use inside its sandbox. */
const AGENT_TOOLS = ["Read", "Grep", "Glob"];

/** @hime5 msch.agent-judge.agent-max-turns Cap on agent turns so one judgement cannot loop indefinitely. */
const AGENT_MAX_TURNS = 50;

/** @hime5 msch.agent-judge.agent-timeout Time after which a judgement gives up and becomes unknown. */
const AGENT_TIMEOUT = "10 minutes";

const sandboxOf = Effect.fn("sandboxOf")(function* sandboxOf(files: readonly JudgedFile[]) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const directory = yield* fs.makeTempDirectoryScoped({ prefix: "msch-judge-" });
  yield* Effect.forEach(
    files,
    ({ name, text }) => {
      const file = path.join(directory, name);
      return fs
        .makeDirectory(path.dirname(file), { recursive: true })
        .pipe(Effect.andThen(fs.writeFileString(file, text)));
    },
    { concurrency: "unbounded", discard: true },
  );
  return directory;
});

const verdictOf = (target: JudgedFile, answer: typeof AgentAnswer.Type): Verdict => {
  if (answer.verdict === "pass") {
    return { status: "pass" };
  }
  if (answer.verdict === "unknown") {
    return unknownBecause(answer.reason);
  }
  return Option.match(lineOfQuote({ text: target.text, quote: answer.quote }), {
    onNone: () => unknownBecause("the quoted text is not in the target file"),
    onSome: (line): Verdict => ({
      status: "violation",
      line,
      quote: answer.quote,
      reason: answer.reason,
    }),
  });
};

const judgeIn = Effect.fn("agentJudge")(function* judging(query: AgentQuery, input: AgentInput) {
  const directory = yield* sandboxOf([input.target, ...input.context]);
  const output = yield* query({
    directory,
    prompt: promptOf(input),
    schema: AGENT_SCHEMA,
    tools: AGENT_TOOLS,
    allowed: AGENT_TOOLS,
    model: AGENT_MODEL,
    effort: AGENT_EFFORT,
    maxTurns: AGENT_MAX_TURNS,
  });
  const answer = yield* Schema.decodeUnknownEffect(AgentAnswer)(output);
  return verdictOf(input.target, answer);
});

const reasonOf = (failure: unknown): string => {
  if (typeof failure === "string") {
    return failure;
  }
  if (failure instanceof Error) {
    return failure.message;
  }
  return String(failure);
};

/** @internal */
export const agentJudge = (
  query: AgentQuery,
): Judge<AgentInput, FileSystem.FileSystem | Path.Path> => ({
  identity: { model: AGENT_MODEL, promptVersion: AGENT_PROMPT_VERSION },
  judge: (input) =>
    judgeIn(query, input).pipe(
      Effect.scoped,
      Effect.timeout(AGENT_TIMEOUT),
      Effect.match({
        onSuccess: (verdict) => verdict,
        onFailure: (failure) => unknownBecause(reasonOf(failure)),
      }),
    ),
});
