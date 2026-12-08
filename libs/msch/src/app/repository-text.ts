import type { H56mConfig } from "@r_masseater/h56m";
import { betterleaks } from "@r_masseater/h56m/presets";
import { CONCEPT_TAG } from "@r_masseater/hime5";
import type { ToolSections } from "@r_masseater/vite-plus-adopt";
import { Array as Arr, pipe } from "effect";

import { textlintFilters, textlintPresets } from "#/features/define-lint-preset/index.ts";
import { exempt } from "#/shared/config/index.ts";

export type TextlintSection = NonNullable<ToolSections["textlint"]>;

type Source = NonNullable<TextlintSection["sources"]>[number];

export type Style = "である" | "ですます";

export interface TextSource {
  readonly files: readonly string[];
  readonly plugins: Readonly<Record<string, boolean | object>>;
  readonly style?: Style;
}

export interface TextOptions {
  readonly properNouns?: readonly string[];
  readonly rules?: Readonly<Record<string, object>>;
  readonly pluginModules?: TextlintSection["pluginModules"];
  readonly sources?: readonly TextSource[];
}

/** @hime5 msch.repository-text.text-ignores Files textlint never checks: agent instructions, installed skills, changelogs and exempt paths. */
export const TEXT_IGNORES = [
  "AGENTS.md",
  "CLAUDE.md",
  ".agents/skills/**",
  "CHANGELOG.md",
  ...exempt,
];

/** @hime5 msch.repository-text.quotation Allowlist pattern for Japanese bracket quotations, so quoted text is not held to the writing rules. */
const QUOTATION = String.raw`/「(?:[^「」]|「[^「」]*」)*」|『(?:[^『』]|『[^『』]*』)*』/`;

/** @hime5 msch.repository-text.speaker Allowlist pattern for speaker blocks fenced with colons, whose dialogue is not held to the writing rules. */
const SPEAKER = String.raw`/^:::[\w-]+\n[\s\S]*?\n:::$/m`;

/** @hime5 msch.repository-text.ellipsis Ellipsis character allowed to repeat without counting as a doubled word. */
const ELLIPSIS = "…";

/** @hime5 msch.repository-text.built-allowances Allowlist patterns msch adds to every repository, kept apart from the proper nouns a repository lists. @internal */
export const BUILT_ALLOWANCES: readonly string[] = [QUOTATION, SPEAKER];

const filtersOf = (properNouns: readonly string[]): Readonly<Record<string, object | boolean>> => ({
  comments: true,
  "node-types": { nodeTypes: ["BlockQuote"] },
  allowlist: { allow: [...BUILT_ALLOWANCES, ...properNouns] },
});

/** @hime5 msch.repository-text.sentence-length Longest sentence, in characters, the writing rules accept. */
const SENTENCE_LENGTH = 120;

/** @hime5 msch.repository-text.kanji-run Most kanji the writing rules accept in a row. */
const KANJI_RUN = 6;

/** @hime5 msch.repository-text.public-lines Patterns of lines that look like secrets but are public, such as Discord ids and minisign public keys. */
const PUBLIC_LINES = [
  String.raw`\b\w*DISCORD_\w*ID = "[0-9]{17,20}"`,
  String.raw`untrusted comment: minisign public key: [0-9A-F]{16}`,
];

/** @hime5 msch.repository-text.exempt-paths Path patterns whose contents the secret scan skips: fixtures, upstream copies and vendored hooks. */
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

/** @hime5 msch.repository-text.tags JSDoc tags every repository keeps: the concept tag hime5 reads, the internal tag that keeps a test-only export alive in fallow, and the stability tag that lets an export of the Effect language service expose an unstable API. */
const TAGS = [CONCEPT_TAG, "internal", "stability"];

/** @hime5 msch.repository-text.allow Comments every repository needs: the interpreter line of a script, the version after a pinned sha that Renovate reads, and the exit condition msch requires on an upstream deviation. */
const ALLOW = ["!/", String.raw`v\d[\w.+-]*$`, String.raw`exit: \S`];

export interface CommentOptions {
  readonly tags?: readonly string[];
  readonly allow?: readonly string[];
}

/** @internal */
export const commentsOf = ({
  tags = [],
  allow = [],
}: CommentOptions = {}): Required<CommentOptions> => ({
  tags: [...TAGS, ...tags],
  allow: [...ALLOW, ...allow],
});
