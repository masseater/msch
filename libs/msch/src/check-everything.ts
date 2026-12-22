import { reportTool } from "./report-tool.ts";
import { msch } from "./tool.ts";

/** @internal */
export const checkEverything = (root: string): ReturnType<typeof reportTool> =>
  reportTool(msch(), root);
