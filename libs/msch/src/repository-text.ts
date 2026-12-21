import type { H56mConfig } from "@r_masseater/h56m";
import { betterleaks } from "@r_masseater/h56m/presets";
import type { ToolSections } from "@r_masseater/vite-plus-adopt";
import { Array as Arr, pipe } from "effect";

import { DEFAULT_ALLOWANCES } from "#/ban-comments/index.ts";
import type { Allowance } from "#/ban-comments/index.ts";
import { exempt } from "#/config/index.ts";
import { textlintFilters, textlintPresets } from "#/define-lint-preset/index.ts";

export type TextlintSection = NonNullable<ToolSections["textlint"]>;

type Source = NonNullable<TextlintSection["sources"]>[number];

/** @hime5 msch.repository-text.style */
export type Style = "である" | "ですます";

/** @hime5 msch.repository-text.text-source */
export interface TextSource {
  readonly files: readonly string[];
  readonly plugins: Readonly<Record<string, boolean | object>>;
  readonly style?: Style;
}

/** @hime5 msch.repository-text.text-options */
export interface TextOptions {
  readonly properNouns?: readonly string[];
  readonly rules?: Readonly<Record<string, object>>;
  readonly pluginModules?: TextlintSection["pluginModules"];
  readonly sources?: readonly TextSource[];
}

/** @hime5 msch.repository-text.text-ignores */
export const TEXT_IGNORES = [
  "AGENTS.md",
  "CLAUDE.md",
  ".agents/skills/**",
  "CHANGELOG.md",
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

const filtersOf = (properNouns: readonly string[]): Readonly<Record<string, object | boolean>> => ({
  comments: true,
  "node-types": { nodeTypes: ["BlockQuote"] },
  allowlist: { allow: [...BUILT_ALLOWANCES, ...properNouns] },
});

/** @hime5 msch.repository-text.sentence-length */
const SENTENCE_LENGTH = 120;

/** @hime5 msch.repository-text.kanji-run */
const KANJI_RUN = 6;

/** @hime5 msch.repository-text.public-lines */
const PUBLIC_LINES = [
  String.raw`\b\w*DISCORD_\w*ID = "[0-9]{17,20}"`,
  String.raw`untrusted comment: minisign public key: [0-9A-F]{16}`,
  String.raw`\bCF_BEACON_TOKEN = "[0-9a-f]{32}"`,
];

/** @hime5 msch.repository-text.exempt-paths */
const EXEMPT_PATHS = [String.raw`(?:^|/)(?:fixtures|upstream|hooks/vendor)/`];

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

export const secretsOf = (): H56mConfig => ({
  extend: { path: betterleaks },
  filter: pipe(
    [...anyOf("finding.line")(PUBLIC_LINES), ...anyOf(`attributes["path"]`)(EXEMPT_PATHS)],
    Arr.join(" || "),
  ),
});

/** @hime5 msch.repository-text.comment-options */
export interface CommentOptions {
  readonly allow?: readonly Allowance[];
}

/** @internal */
export const commentsOf = ({ allow = [] }: CommentOptions = {}): Required<CommentOptions> => ({
  allow: [...DEFAULT_ALLOWANCES, ...allow],
});
