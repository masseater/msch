export const JAPANESE = /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u;

/** @msch video.intro */
export const VIDEO_INTROS = ["beats", "plain"] as const;

export type VideoIntro = (typeof VIDEO_INTROS)[number];

export const DECISION_MODEL = "cloudflare/@cf/cloudflare/clef-flash";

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

export const USAGE_SPOOL = "node_modules/.cache/usage-meter";
