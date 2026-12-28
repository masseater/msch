import { layer as nodeServicesLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import type { sdkAgentQuery } from "@r_masseater/msch-checks/agent-query";
import { Array as Arr, Effect, FileSystem, Order, String as Str, pipe } from "effect";
import type { Path } from "effect";
import { expect } from "vite-plus/test";

import { agentJudge } from "./agent-judge.ts";
import type { AgentInput } from "./judge-input.ts";
import type { Verdict } from "./verdict.ts";

type AgentQuery = typeof sdkAgentQuery;
type AgentRequest = Parameters<typeof sdkAgentQuery>[0];

/** @hime5 msch.test.agent-judge.violation-line */
const VIOLATION_LINE = 3;

/** @hime5 msch.test.agent-judge.quote */
const QUOTE = "Always run the check.";

/** @hime5 msch.test.agent-judge.input */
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

const judgeWith = (
  answer: (report: string) => unknown,
): Effect.Effect<Verdict, never, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* judging() {
    const fs = yield* FileSystem.FileSystem;
    const query: AgentQuery = (request) => reportOf(fs, request).pipe(Effect.map(answer));
    return yield* agentJudge(query).judge(input);
  });

/** @hime5 msch.test.agent-judge.locates-a-violation-by-its-quote */
const locatesAViolationByItsQuote = Effect.gen(function* locatesAViolationByItsQuote() {
  const verdict = yield* judgeWith((reason) => ({ verdict: "violation", quote: QUOTE, reason }));

  expect(verdict).toStrictEqual({
    status: "violation",
    line: VIOLATION_LINE,
    quote: QUOTE,
    reason:
      "files=skills/a/SKILL.md,skills/a/usecases/run.md,skills/b/SKILL.md tools=Read,Grep,Glob model=sonnet",
  });
});

/** @hime5 msch.test.agent-judge.passes */
const passes = Effect.gen(function* passes() {
  const verdict = yield* judgeWith((reason) => ({ verdict: "pass", quote: "", reason }));

  expect(verdict.status).toBe("pass");
});

/** @hime5 msch.test.agent-judge.discards-a-quote-that-the-file-does-not-hold */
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

/** @hime5 msch.test.agent-judge.keeps-unknown-unknown */
const keepsUnknownUnknown = Effect.gen(function* keepsUnknownUnknown() {
  const verdict = yield* judgeWith(() => ({
    verdict: "unknown",
    quote: "",
    reason: "Not enough to decide.",
  }));

  expect(verdict).toStrictEqual({ status: "unknown", reason: "Not enough to decide." });
});

/** @hime5 msch.test.agent-judge.reports-a-malformed-answer */
const reportsAMalformedAnswer = Effect.gen(function* reportsAMalformedAnswer() {
  const verdict = yield* judgeWith(() => ({ verdict: "maybe" }));

  expect(verdict.status).toBe("unknown");
});

/** @hime5 msch.test.agent-judge.reports-a-failed-agent */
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
