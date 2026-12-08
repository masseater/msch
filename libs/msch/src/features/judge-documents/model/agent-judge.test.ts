import { layer as nodeServicesLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import type { AgentQuery, AgentRequest } from "@r_masseater/node-repo/agent-query";
import { Array as Arr, Effect, FileSystem, Order, String as Str, pipe } from "effect";
import type { Path } from "effect";
import { expect } from "vite-plus/test";

import { agentJudge } from "./agent-judge.ts";
import type { AgentInput } from "./judge-input.ts";
import type { Verdict } from "./verdict.ts";

/**
 * Line of the target file where the quoted violation sits.
 * @hime5 msch.test.agent-judge.violation-line
 */
const VIOLATION_LINE = 3;

/**
 * Sentence the target skill shares with another skill, quoted as the violation.
 * @hime5 msch.test.agent-judge.quote
 */
const QUOTE = "Always run the check.";

/**
 * Rule asking whether a skill restates another, with the target skill and its context files.
 * @hime5 msch.test.agent-judge.input
 */
const input: AgentInput = {
  rule: {
    kind: "agent",
    id: "skill-restates-skill",
    files: ["**/skills/*/SKILL.md"],
    context: ["../*/SKILL.md", "./**/*.md"],
    question: "Does it restate another skill?",
    message: "Keep each rule in one skill.",
  },
  target: { name: "skills/a/SKILL.md", text: `# A\n\n${QUOTE}\n` },
  context: [
    { name: "skills/a/usecases/run.md", text: "# Run\n" },
    { name: "skills/b/SKILL.md", text: `# B\n\n${QUOTE}\n` },
  ],
};

/** Describes what the agent received: the Markdown files copied for it, its tools and its model. */
const reportOf = (fs: FileSystem.FileSystem, request: AgentRequest): Effect.Effect<string> =>
  Effect.gen(function* reporting() {
    const files = yield* fs
      .readDirectory(request.directory, { recursive: true })
      .pipe(Effect.orDie);
    const names = pipe(
      files,
      Arr.filter(Str.endsWith(".md")),
      Arr.sortBy(Order.String),
      Arr.join(","),
    );
    return `files=${names} tools=${Arr.join(request.tools, ",")} model=${request.model}`;
  });

/** Judges the fixture input with a stub agent whose answer is built from what it received. */
const judgeWith = (
  answer: (report: string) => unknown,
): Effect.Effect<Verdict, never, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* judging() {
    const fs = yield* FileSystem.FileSystem;
    const query: AgentQuery = (request) => reportOf(fs, request).pipe(Effect.map(answer));
    return yield* agentJudge(query).judge(input);
  });

/**
 * A violation is placed on the line holding its quote, with the agent run on an isolated copy.
 * @hime5 msch.test.agent-judge.locates-a-violation-by-its-quote
 */
const locatesAViolationByItsQuote = Effect.gen(function* locatesAViolationByItsQuote() {
  const verdict = yield* judgeWith((reason) => ({ verdict: "violation", quote: QUOTE, reason }));

  expect(verdict).toStrictEqual({
    status: "violation",
    line: VIOLATION_LINE,
    quote: QUOTE,
    reason:
      "files=skills/a/SKILL.md,skills/a/usecases/run.md,skills/b/SKILL.md tools=Read,Grep,Glob model=claude-sonnet-5-5",
  });
});

/**
 * An agent answering pass yields a passing verdict.
 * @hime5 msch.test.agent-judge.passes
 */
const passes = Effect.gen(function* passes() {
  const verdict = yield* judgeWith((reason) => ({ verdict: "pass", quote: "", reason }));

  expect(verdict.status).toBe("pass");
});

/**
 * A violation quoting text absent from the target file becomes unknown.
 * @hime5 msch.test.agent-judge.discards-a-quote-that-the-file-does-not-hold
 */
const discardsAQuoteThatTheFileDoesNotHold = Effect.gen(function* discardsInventedQuote() {
  const verdict = yield* judgeWith((reason) => ({
    verdict: "violation",
    quote: "Text that no file holds.",
    reason,
  }));

  expect(verdict).toStrictEqual({
    status: "unknown",
    reason: "the quoted text is not in the target file",
  });
});

/**
 * An unknown answer stays unknown with the agent's reason.
 * @hime5 msch.test.agent-judge.keeps-unknown-unknown
 */
const keepsUnknownUnknown = Effect.gen(function* keepsUnknownUnknown() {
  const verdict = yield* judgeWith(() => ({
    verdict: "unknown",
    quote: "",
    reason: "Not enough to decide.",
  }));

  expect(verdict).toStrictEqual({ status: "unknown", reason: "Not enough to decide." });
});

/**
 * An answer that does not fit the verdict shape becomes unknown.
 * @hime5 msch.test.agent-judge.reports-a-malformed-answer
 */
const reportsAMalformedAnswer = Effect.gen(function* reportsAMalformedAnswer() {
  const verdict = yield* judgeWith(() => ({ verdict: "maybe" }));

  expect(verdict.status).toBe("unknown");
});

/**
 * A failed agent run becomes unknown with the failure as reason.
 * @hime5 msch.test.agent-judge.reports-a-failed-agent
 */
const reportsAFailedAgent = Effect.gen(function* reportsAFailedAgent() {
  const verdict = yield* agentJudge(() =>
    Effect.fail("the agent ended with error_max_turns"),
  ).judge(input);

  expect(verdict).toStrictEqual({
    status: "unknown",
    reason: "the agent ended with error_max_turns",
  });
});

layer(nodeServicesLayer)("agentJudge", (it) => {
  it.effect(
    "locates a violation by its quoted text in an isolated copy",
    () => locatesAViolationByItsQuote,
  );

  it.effect("reports a pass", () => passes);

  it.effect(
    "discards a quote the target file does not hold",
    () => discardsAQuoteThatTheFileDoesNotHold,
  );

  it.effect("keeps an unknown answer unknown", () => keepsUnknownUnknown);

  it.effect("reports a malformed answer as unknown", () => reportsAMalformedAnswer);

  it.effect("reports a failed agent as unknown", () => reportsAFailedAgent);
});
