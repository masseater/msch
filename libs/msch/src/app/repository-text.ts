import type { H56mConfig } from "@r_masseater/h56m";
import { betterleaks } from "@r_masseater/h56m/presets";
import type { ToolSections } from "@r_masseater/vite-plus-adopt";
import { Array as Arr, pipe } from "effect";

import { textlintFilters, textlintPresets } from "#/features/define-lint-preset/index.ts";
import { exempt } from "#/shared/config/index.ts";

/** The textlint section of the Vite+ config. */
export type TextlintSection = NonNullable<ToolSections["textlint"]>;

/** One extra set of files textlint checks with its own plugins and rules. */
type Source = NonNullable<TextlintSection["sources"]>[number];

/** Japanese sentence ending a text must keep throughout: plain or polite form. */
export type Style = "である" | "ですます";

/** Files a repository wants textlint to read with extra plugins and an optional sentence style. */
export interface TextSource {
  readonly files: readonly string[];
  readonly plugins: Readonly<Record<string, boolean | object>>;
  readonly style?: Style;
}

/** Textlint settings a repository adds: allowed proper nouns, rules, plugins and extra sources. */
export interface TextOptions {
  readonly properNouns?: readonly string[];
  readonly rules?: Readonly<Record<string, object>>;
  readonly pluginModules?: TextlintSection["pluginModules"];
  readonly sources?: readonly TextSource[];
}

/**
 * Files textlint never checks: agent instructions, installed skills, changelogs and exempt paths.
 * @hime5 msch.repository-text.text-ignores
 */
export const TEXT_IGNORES = [
  "AGENTS.md",
  "CLAUDE.md",
  ".agents/skills/**",
  "CHANGELOG.md",
  ...exempt,
];

/**
 * Allowlist pattern for Japanese bracket quotations, so quoted text is not held to the writing
 * rules.
 * @hime5 msch.repository-text.quotation
 */
const QUOTATION = String.raw`/「(?:[^「」]|「[^「」]*」)*」|『(?:[^『』]|『[^『』]*』)*』/`;

/**
 * Allowlist pattern for speaker blocks fenced with colons, whose dialogue is not held to the
 * writing rules.
 * @hime5 msch.repository-text.speaker
 */
const SPEAKER = String.raw`/^:::[\w-]+\n[\s\S]*?\n:::$/m`;

/**
 * Ellipsis character allowed to repeat without counting as a doubled word.
 * @hime5 msch.repository-text.ellipsis
 */
const ELLIPSIS = "…";

/**
 * Allowlist patterns msch adds to every repository, kept apart from the proper nouns a repository
 * lists.
 * @internal
 * @hime5 msch.repository-text.built-allowances
 */
export const BUILT_ALLOWANCES: readonly string[] = [QUOTATION, SPEAKER];

/**
 * Builds the textlint filters: comments, block quotes and the allowlist with the given proper
 * nouns.
 */
const filtersOf = (properNouns: readonly string[]): Readonly<Record<string, object | boolean>> => ({
  comments: true,
  "node-types": { nodeTypes: ["BlockQuote"] },
  allowlist: { allow: [...BUILT_ALLOWANCES, ...properNouns] },
});

/**
 * Longest sentence, in characters, the writing rules accept.
 * @hime5 msch.repository-text.sentence-length
 */
const SENTENCE_LENGTH = 120;

/**
 * Most kanji the writing rules accept in a row.
 * @hime5 msch.repository-text.kanji-run
 */
const KANJI_RUN = 6;

/**
 * Patterns of lines that look like secrets but are public, such as Discord ids and minisign public
 * keys.
 * @hime5 msch.repository-text.public-lines
 */
const PUBLIC_LINES = [
  String.raw`\b\w*DISCORD_\w*ID = "[0-9]{17,20}"`,
  String.raw`untrusted comment: minisign public key: [0-9A-F]{16}`,
];

/**
 * Path patterns whose contents the secret scan skips: fixtures, upstream copies and vendored hooks.
 * @hime5 msch.repository-text.exempt-paths
 */
const EXEMPT_PATHS = [String.raw`(?:^|/)(?:fixtures|upstream|hooks/vendor)/`];

/** Writing rules msch applies to Japanese text in the given sentence style. */
const builtRules = (style: Style): Readonly<Record<string, boolean | object>> => ({
  "@textlint-ja/preset-ai-writing": true,
  "@r_masseater/preset-ja": true,
  "preset-ja-technical-writing": {
    "sentence-length": { max: SENTENCE_LENGTH },
    "ja-no-mixed-period": { allowPeriodMarks: [":"] },
    "no-mix-dearu-desumasu": { preferInBody: style, preferInList: style },
    "max-kanji-continuous-len": { max: KANJI_RUN },
    "ja-no-successive-word": { allow: [ELLIPSIS] },
  },
});

/** Builds the textlint section from the repository's text settings and the built-in rules. */
export const textlintOf = ({
  properNouns = [],
  rules = {},
  pluginModules = {},
  sources = [],
}: TextOptions): TextlintSection => {
  const filters = filtersOf(properNouns);
  return {
    ignores: [
      ...TEXT_IGNORES,
      ...pipe(
        sources,
        Arr.flatMap(({ files }) => files),
      ),
    ],
    presets: textlintPresets,
    filterModules: textlintFilters,
    pluginModules,
    reportUnusedDirectives: true,
    sources: pipe(
      sources,
      Arr.map(({ files, plugins, style = "である" }): Source => ({
        files: [...files],
        plugins: { ...plugins },
        rules: { ...rules, ...builtRules(style) },
        filters,
      })),
    ),
    filters,
    rules: { ...rules, ...builtRules("である") },
  };
};

/** Builds a filter expression that matches a subject against any of the patterns. */
const anyOf =
  (subject: string) =>
  (patterns: readonly string[]): readonly string[] => {
    if (Arr.isReadonlyArrayEmpty(patterns)) {
      return [];
    }
    const listed = pipe(
      patterns,
      Arr.map((pattern) => `\`${pattern}\``),
      Arr.join(", "),
    );
    return [`matchesAny(${subject}, [${listed}])`];
  };

/**
 * Builds the h56m settings: the Betterleaks preset with public lines and exempt paths filtered out.
 */
export const secretsOf = (): H56mConfig => ({
  extend: { path: betterleaks },
  filter: pipe(
    [...anyOf("finding.line")(PUBLIC_LINES), ...anyOf(`attributes["path"]`)(EXEMPT_PATHS)],
    Arr.join(" || "),
  ),
});
