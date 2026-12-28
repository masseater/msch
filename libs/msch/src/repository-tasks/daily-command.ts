import { ZIZMOR_ONLINE } from "@r_masseater/msch-vocabulary";
import { Array as Arr, pipe } from "effect";

import { TOOL_COMMANDS } from "./tool-commands.ts";

/** @hime5 msch.daily-command.broker-token */
const BROKER_TOKEN = `GH_TOKEN="\${GITHUB_APP_TOKEN:-$GH_TOKEN}"`;

/** @hime5 msch.daily-command.lookups */
const LOOKUPS = [
  "msch exits",
  "msch published --landed",
  `${BROKER_TOKEN} msch upstream`,
  `${BROKER_TOKEN} msch refs`,
];

/** @hime5 msch.daily-command.workflow-lint */
const WORKFLOW_LINT = `${BROKER_TOKEN} ${ZIZMOR_ONLINE}=true ${TOOL_COMMANDS.fu4}`;

const everyPart = (parts: readonly string[]): string =>
  Arr.join(
    [
      "failed=0",
      ...pipe(
        parts,
        Arr.map((part) => `${part} || failed=1`),
      ),
      'exit "$failed"',
    ],
    "; ",
  );

/** @internal */
export const dailyCommandOf = (workflows: boolean): string => {
  if (workflows) {
    return everyPart([...LOOKUPS, WORKFLOW_LINT]);
  }
  return everyPart(LOOKUPS);
};
