import { reportFindings } from "@r_masseater/node-repo/findings";
import { checkTool } from "@r_masseater/vpa/run";
import { Effect } from "effect";

/** @internal */
export const reportTool = Effect.fn(function* reportTool(
  tool: Parameters<typeof checkTool>[0],
  root: string,
) {
  const outcome = yield* checkTool(tool, root);
  return yield* reportFindings(outcome);
});
