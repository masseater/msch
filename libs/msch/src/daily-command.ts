import { ZIZMOR_ONLINE } from "#/guard-workflows/index.ts";

import { TOOL_COMMANDS } from "./tool-commands.ts";

/** @hime5 msch.daily-command.broker-token */
const BROKER_TOKEN = `GH_TOKEN="\${GITHUB_APP_TOKEN:-$GH_TOKEN}"`;

/** @hime5 msch.daily-command.daily */
const DAILY = `msch exits; msch published --landed; ${BROKER_TOKEN} msch upstream; ${BROKER_TOKEN} msch refs`;

/** @internal */
export const dailyCommandOf = (workflows: boolean): string => {
  if (workflows) {
    return `${DAILY}; ${BROKER_TOKEN} ${ZIZMOR_ONLINE}=true ${TOOL_COMMANDS.fu4}`;
  }
  return DAILY;
};
