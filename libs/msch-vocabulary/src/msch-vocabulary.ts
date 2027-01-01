/** @hime5 msch.config.japanese-letter */
export const JAPANESE = /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u;

/** @hime5 msch.config.decision-model */
export const DECISION_MODEL = "cloudflare/@cf/cloudflare/clef-flash";

/** @hime5 msch.config.decision-timeout */
export const DECISION_TIMEOUT_MS = 50_000;

/** @hime5 msch.config.usage-spool */
export const USAGE_SPOOL = "node_modules/.cache/usage-meter.sqlite";

/** @hime5 msch.config.usage-task */
export const USAGE_TASK = "usage";
