import type { H56mConfig } from "@r_masseater/h56m";
import { betterleaks } from "@r_masseater/h56m/presets";
import type { ToolSections } from "@r_masseater/vite-plus-adopt";
import { Array as Arr, Record as Rec, pipe } from "effect";

import {
  textlintFilters,
  textlintPresets,
  zennMarkdown,
} from "#/features/define-lint-preset/index.ts";
import { exempt } from "#/shared/config/index.ts";

type Source = NonNullable<NonNullable<ToolSections["textlint"]>["sources"]>[number];

export interface TextSource {
  readonly files: readonly string[];
  readonly plugins: Readonly<Record<string, boolean | object>>;
}

export interface TextOptions {
  readonly properNouns?: readonly string[];
  readonly rules?: Readonly<Record<string, object>>;
  readonly sources?: readonly TextSource[];
}

export interface BuiltTextOptions extends TextOptions {
  readonly articles: readonly string[];
}

export const TEXT_IGNORES = [
  "AGENTS.md",
  "CLAUDE.md",
  ".agents/skills/**",
  "CHANGELOG.md",
  ...exempt,
];
const ZENN_MARKDOWN = "zenn-markdown";
const QUOTATION = String.raw`/「(?:[^「」]|「[^「」]*」)*」|『(?:[^『』]|『[^『』]*』)*』/`;
const SPEAKER = String.raw`/^:::[\w-]+\n[\s\S]*?\n:::$/m`;
const ELLIPSIS = "…";
const filtersOf = (properNouns: readonly string[]): Readonly<Record<string, object | boolean>> => ({
  comments: true,
  "node-types": { nodeTypes: ["BlockQuote"] },
  allowlist: { allow: [QUOTATION, SPEAKER, ...properNouns] },
});
const SENTENCE_LENGTH = 120;
const KANJI_RUN = 6;
const PUBLIC_LINES = [
  String.raw`\bCF_BEACON_TOKEN = "[0-9a-f]{32}"`,
  String.raw`\b\w*DISCORD_\w*ID = "[0-9]{17,20}"`,
  String.raw`untrusted comment: minisign public key: [0-9A-F]{16}`,
];
const EXEMPT_PATHS = [String.raw`(?:^|/)(?:fixtures|upstream|hooks/vendor)/`];

type Style = "である" | "ですます";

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

export const builtTextRuleNames: readonly string[] = Rec.keys(builtRules("である"));

export const textlintOf = ({
  properNouns = [],
  rules = {},
  sources = [],
  articles,
}: BuiltTextOptions): NonNullable<ToolSections["textlint"]> => {
  const textRules = { ...rules, ...builtRules("である") };
  const filters = filtersOf(properNouns);
  const articleSources = Arr.filter(
    [
      {
        files: [...articles],
        plugins: { [ZENN_MARKDOWN]: true },
        rules: { ...rules, ...builtRules("ですます") },
        filters,
      } satisfies Source,
    ],
    () => Arr.isReadonlyArrayNonEmpty(articles),
  );
  return {
    ignores: [...TEXT_IGNORES, ...articles],
    presets: textlintPresets,
    filterModules: textlintFilters,
    pluginModules: { [ZENN_MARKDOWN]: zennMarkdown },
    reportUnusedDirectives: true,
    sources: pipe(
      sources,
      Arr.map(({ files, plugins }): Source => ({
        files: [...files],
        plugins: { ...plugins },
        rules: textRules,
        filters,
      })),
      Arr.appendAll(articleSources),
    ),
    filters,
    rules: textRules,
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
