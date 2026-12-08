/** @hime5 msch.config.japanese-letter Recognizes a Japanese letter, which tells a Japanese text from an English one. */
export const JAPANESE = /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u;

/** @hime5 msch.config.video-intros Ways a generated video may open: on the beat of its music or without one. */
export const VIDEO_INTROS = ["beats", "plain"] as const;

export type VideoIntro = (typeof VIDEO_INTROS)[number];

/** @hime5 msch.config.decision-model Model that decides judgement calls a fixed rule cannot, such as whether a text breaks a writing rule. */
export const DECISION_MODEL = "cloudflare/@cf/cloudflare/clef-flash";

/** @hime5 msch.config.decision-timeout Longest wait for the decision model before its answer is given up on. */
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

/** @hime5 msch.config.usage-spool Directory where model usage is collected before it is reported. */
export const USAGE_SPOOL = "node_modules/.cache/usage-meter";
