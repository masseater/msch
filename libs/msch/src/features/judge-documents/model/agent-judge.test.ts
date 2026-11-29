import { layer as nodeServicesLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { Effect, Path } from "effect";
import type { FileSystem } from "effect";
import type { ChildProcessSpawner } from "effect/process";
import { expect } from "vite-plus/test";

import { agentJudge } from "./agent-judge.ts";
import type { AgentInput } from "./judge-input.ts";
import type { Verdict } from "./verdict.ts";

const VIOLATION_LINE = 3;

const input: AgentInput = {
  rule: {
    kind: "agent",
    id: "skill-restates-skill",
    files: ["**/skills/*/SKILL.md"],
    context: ["../*/SKILL.md", "./**/*.md"],
    question: "Does it restate another skill?",
    message: "Keep each rule in one skill.",
  },
  target: { name: "skills/a/SKILL.md", text: "# A\n\nAlways run the check.\n" },
  context: [
    { name: "skills/a/usecases/run.md", text: "# Run\n" },
    { name: "skills/b/SKILL.md", text: "# B\n\nAlways run the check.\n" },
  ],
};

const judgeIn = (
  mode: string,
): Effect.Effect<
  Verdict,
  never,
  FileSystem.FileSystem | Path.Path | ChildProcessSpawner.ChildProcessSpawner
> =>
  Effect.gen(function* judging() {
    const path = yield* Path.Path;
    const script = path.join(import.meta.dirname, "fake-claude.test.support.ts");
    const claude = agentJudge({ command: [process.execPath, script, mode] });
    return yield* claude.judge(input);
  });

const locatesAViolationByItsQuote = Effect.gen(function* locatesAViolationByItsQuote() {
  const verdict = yield* judgeIn("violation");
  expect(verdict).toStrictEqual({
    status: "violation",
    line: VIOLATION_LINE,
    quote: "Always run the check.",
    reason:
      "files=skills/a/SKILL.md,skills/a/usecases/run.md,skills/b/SKILL.md restricted=true tools=Read,Grep,Glob model=claude-sonnet-5-5",
  });
});

const passes = Effect.gen(function* passes() {
  const verdict = yield* judgeIn("pass");
  expect(verdict.status).toBe("pass");
});

const discardsAQuoteThatTheFileDoesNotHold = Effect.gen(function* discardsInventedQuote() {
  const verdict = yield* judgeIn("invented");
  expect(verdict).toStrictEqual({
    status: "unknown",
    reason: "the quoted text is not in the target file",
  });
});

const keepsUnknownUnknown = Effect.gen(function* keepsUnknownUnknown() {
  const verdict = yield* judgeIn("unknown");
  expect(verdict).toStrictEqual({ status: "unknown", reason: "Not enough to decide." });
});

const reportsAnErrorResult = Effect.gen(function* reportsAnErrorResult() {
  const verdict = yield* judgeIn("error");
  expect(verdict.status).toBe("unknown");
});

const reportsAFailedProcess = Effect.gen(function* reportsAFailedProcess() {
  const verdict = yield* judgeIn("crash");
  expect(verdict).toStrictEqual({
    status: "unknown",
    reason: "claude exited with 3: claude: boom",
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
  it.effect("reports an error result as unknown", () => reportsAnErrorResult);
  it.effect("reports a failed process as unknown", () => reportsAFailedProcess);
});
