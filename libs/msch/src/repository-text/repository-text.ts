import { AGENTS_FILE, CLAUDE_FILE } from "@r_masseater/glossary";
import { textModules } from "@r_masseater/msch-oxlint/japanese-text";
import { CHANGELOG_FILE, exempt } from "@r_masseater/msch-vocabulary";
import type { UserConfig } from "vite-plus";

type TextlintSection = NonNullable<UserConfig["textlint"]>;

/** @hime5 msch.repository-text.text-ignores */
const TEXT_IGNORES: readonly string[] = [
  AGENTS_FILE,
  CLAUDE_FILE,
  ".agents/skills/**",
  CHANGELOG_FILE,
  ...exempt,
];

/** @hime5 msch.repository-text.quotation */
const QUOTATION = String.raw`/「(?:[^「」]|「[^「」]*」)*」|『(?:[^『』]|『[^『』]*』)*』/`;

/** @hime5 msch.repository-text.speaker */
const SPEAKER = String.raw`/^:::[\w-]+\n[\s\S]*?\n:::$/m`;

/** @hime5 msch.repository-text.ellipsis */
const ELLIPSIS = "…";

/**
 * @hime5 msch.repository-text.built-allowances
 * @internal
 */
export const BUILT_ALLOWANCES: readonly string[] = [QUOTATION, SPEAKER];

/** @hime5 msch.repository-text.filters */
const FILTERS: NonNullable<TextlintSection["filters"]> = {
  "node-types": { nodeTypes: ["BlockQuote"] },
  allowlist: { allow: BUILT_ALLOWANCES },
};

/** @hime5 msch.repository-text.sentence-length */
const SENTENCE_LENGTH = 120;

/** @hime5 msch.repository-text.kanji-run */
const KANJI_RUN = 6;

/** @hime5 msch.repository-text.style */
const STYLE = "である";

/** @hime5 msch.repository-text.rules */
const RULES: NonNullable<TextlintSection["rules"]> = {
  "@textlint-ja/preset-ai-writing": true,
  "@r_masseater/preset-ja": true,
  "preset-ja-technical-writing": {
    "sentence-length": { max: SENTENCE_LENGTH },
    "ja-no-mixed-period": { allowPeriodMarks: [":"] },
    "no-mix-dearu-desumasu": { preferInBody: STYLE, preferInList: STYLE },
    "max-kanji-continuous-len": { max: KANJI_RUN },
    "ja-no-successive-word": { allow: [ELLIPSIS] },
  },
};

/** @internal */
export const TEXTLINT: TextlintSection = {
  ignores: TEXT_IGNORES,
  ...textModules(),
  filters: FILTERS,
  rules: RULES,
};
