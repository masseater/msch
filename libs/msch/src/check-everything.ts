import { reportFindings } from "@r_masseater/node-repo/findings";
import { mergeOutcomes } from "@r_masseater/vpa";
import { checkTool } from "@r_masseater/vpa/run";
import { Effect } from "effect";

import { reportTool } from "./report-tool.ts";
import { msch } from "./tool.ts";

const comparedHistory = Effect.fn(function* comparedHistory(root: string) {
  const { historyOutcome } = yield* Effect.promise(() => import("./history-outcome.ts"));
  return yield* historyOutcome(root);
});

/** @internal */
export const checkEverything = Effect.fn(function* checkEverything(root: string, history: boolean) {
  if (!history) {
    return yield* reportTool(msch(), root);
  }
  const compared = yield* comparedHistory(root);
  const checked = yield* checkTool(msch(), root);
  return yield* reportFindings(mergeOutcomes([checked, compared]));
});
