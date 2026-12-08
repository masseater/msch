import { judgeText } from "@r_masseater/oxlint-plugin-decision";
import { Effect } from "effect";

import { DECISION_MODEL, DECISION_TIMEOUT_MS } from "#/shared/config/index.ts";

import type { DecisionInput } from "./judge-input.ts";
import type { Judge } from "./judge.ts";
import { textOfLine, unknownBecause } from "./verdict.ts";
import type { Verdict } from "./verdict.ts";

/** @hime5 msch.decision-judge.answered-yes Reason given for a violation found by the decision model. */
const ANSWERED_YES = "The decision model answered yes.";

const judgeDecision = ({ rule, target: { text } }: DecisionInput): Effect.Effect<Verdict> =>
  Effect.sync((): Verdict => {
    const judged = judgeText({
      rule: { id: rule.id, question: rule.question, cutoff: rule.cutoff },
      text,
      model: DECISION_MODEL,
      timeoutMs: DECISION_TIMEOUT_MS,
    });
    if (judged.status === "violation") {
      return {
        status: "violation",
        line: judged.line,
        quote: textOfLine({ text, line: judged.line }),
        reason: ANSWERED_YES,
      };
    }
    if (judged.status === "pass") {
      return { status: "pass" };
    }
    return unknownBecause(judged.reason);
  });

/** @hime5 msch.decision-judge.judge Judge that checks documents against decision rules with the decision model, identified by model and prompt version for caching. @internal */
export const DECISION_JUDGE: Judge<DecisionInput, never> = {
  identity: { model: DECISION_MODEL, promptVersion: 1 },
  judge: judgeDecision,
};
