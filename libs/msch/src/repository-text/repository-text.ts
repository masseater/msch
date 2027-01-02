import { AGENTS_FILE, CLAUDE_FILE } from "@r_masseater/glossary";
import { recommended } from "@r_masseater/h56m-rules";
import {
  sharedTextlintFilters,
  sharedTextlintPresets,
} from "@r_masseater/msch-oxlint/define-lint-preset";
import { CHANGELOG_FILE, exempt } from "@r_masseater/msch-vocabulary";
import { mergeValue } from "@r_masseater/msch-workspace/merge-value";
import { Array as Arr, Option, Predicate, pipe } from "effect";
import type { UserConfig } from "vite-plus";

export type TextlintSection = NonNullable<UserConfig["textlint"]>;

type Source = NonNullable<TextlintSection["sources"]>[number];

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

/** @hime5 msch.repository-text.public-lines */
const PUBLIC_LINES = [
  String.raw`\b\w*DISCORD_\w*ID = "[0-9]{17,20}"`,
  String.raw`untrusted comment: minisign public key: [0-9A-F]{16}`,
];

/** @hime5 msch.repository-text.exempt-paths */
const EXEMPT_PATHS = [String.raw`(?:^|/)(?:fixtures|upstream|hooks/vendor|patches/crates)/`];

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
  presets: sharedTextlintPresets(),
  filterModules: sharedTextlintFilters(),
  filters: FILTERS,
  rules: RULES,
};

type Rules = NonNullable<TextlintSection["rules"]>;

const merged =
  (own: Rules = {}) =>
  (base: Rules): Rules =>
    pipe(
      Option.some(mergeValue(base, own)),
      Option.filter((value): value is Rules => Predicate.isObject(value)),
      Option.getOrElse(() => base),
    );

const settingsFor =
  (given: TextlintSection) =>
  (source: Source): Source => ({
    ...source,
    rules: pipe(RULES, merged(given.rules), merged(source.rules)),
    filters: pipe(FILTERS, merged(given.filters), merged(source.filters)),
  });

/** @internal */
export const textlintGiven = (given: TextlintSection): TextlintSection => {
  const { sources = [], ignores = [] } = given;
  return {
    ...given,
    ignores: [
      ...ignores,
      ...pipe(
        sources,
        Arr.flatMap(({ files }) => files),
      ),
    ],
    sources: pipe(sources, Arr.map(settingsFor(given))),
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

/** @internal */
export const SECRETS: NonNullable<UserConfig["h56m"]> = {
  extends: [recommended()],
  filter: pipe(
    [...anyOf("finding.line")(PUBLIC_LINES), ...anyOf(`attributes["path"]`)(EXEMPT_PATHS)],
    Arr.join(" || "),
  ),
};
