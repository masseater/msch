/**
 * Recognizes a Japanese letter, which tells a Japanese text from an English one.
 * @hime5 msch.config.japanese-letter
 */
export const JAPANESE = /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u;

/**
 * Ways a generated video may open: on the beat of its music or without one.
 * @hime5 msch.config.video-intros
 */
export const VIDEO_INTROS = ["beats", "plain"] as const;

/** One way a generated video may open. */
export type VideoIntro = (typeof VIDEO_INTROS)[number];

/**
 * Model that decides judgement calls a fixed rule cannot, such as whether a text breaks a writing
 * rule.
 * @hime5 msch.config.decision-model
 */
export const DECISION_MODEL = "cloudflare/@cf/cloudflare/clef-flash";

/**
 * Longest wait for the decision model before its answer is given up on.
 * @hime5 msch.config.decision-timeout
 */
export const DECISION_TIMEOUT_MS = 50_000;

export {
  RENOVATE_PRESET,
  RENOVATE_PRESET_SETTINGS,
  SELF_HOMEPAGE,
  SELF_NAME,
  SELF_REPOSITORY,
} from "./self.ts";

export { exempt, generated } from "./exempt.ts";

export { INSTRUMENTATION, requiredStack } from "./required-stack.ts";

/**
 * Directory where model usage is collected before it is reported.
 * @hime5 msch.config.usage-spool
 */
export const USAGE_SPOOL = "node_modules/.cache/usage-meter";
