import { ZIZMOR_ONLINE } from "#/guard-workflows/index.ts";
import { TOOL_BINS } from "#/tool-bins.ts";

/**
 * @hime5 msch.tool-commands.y8
 * @internal
 */
export const Y8 = `node ${TOOL_BINS.y8}`;

/**
 * @hime5 msch.tool-commands.wism
 * @internal
 */
export const WISM = `node ${TOOL_BINS.wism}`;

/**
 * @hime5 msch.tool-commands.fu4
 * @internal
 */
export const FU4 = `node ${TOOL_BINS.fu4}`;

/** @hime5 msch.tool-commands.broker-token */
const BROKER_TOKEN = `GH_TOKEN="\${GITHUB_APP_TOKEN:-$GH_TOKEN}"`;

/**
 * @hime5 msch.tool-commands.daily
 * @internal
 */
export const DAILY = `msch exits; msch published --landed; ${BROKER_TOKEN} msch upstream; ${BROKER_TOKEN} msch refs`;

/**
 * @hime5 msch.tool-commands.daily-with-workflows
 * @internal
 */
export const DAILY_WITH_WORKFLOWS = `${DAILY}; ${BROKER_TOKEN} ${ZIZMOR_ONLINE}=true ${FU4}`;
