export const JAPANESE = /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u;

/** @msch video.intro */
export const VIDEO_INTROS = ["beats", "plain"] as const;

export type VideoIntro = (typeof VIDEO_INTROS)[number];
