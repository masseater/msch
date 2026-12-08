import { CONCEPT_TAG } from "@r_masseater/hime5";
import { Array as Arr, pipe } from "effect";

/**
 * Patterns of comments that tools read as instructions, which the comment ban lets stay.
 * @hime5 msch.comment-directives.comment-directives
 */
export const COMMENT_DIRECTIVES: readonly string[] = [
  String.raw`\* @internal \*?$`,
  String.raw`\* @${CONCEPT_TAG} \S+ \*?$`,
  String.raw`\* @stability (?:experimental|unstable) \*?$`,
  String.raw`shellcheck (?:source|shell)=`,
  String.raw`exit: \S`,
  "> statement-breakpoint$",
  "/ <reference (?:types|path|lib)=",
];

/**
 * Linters, formatters and coverage tools whose disable comments are recognized.
 * @hime5 msch.comment-directives.suppressing-tools
 */
const TOOLS = [
  "eslint",
  "oxlint",
  "textlint",
  "y8",
  "markdownlint",
  "biome",
  "prettier",
  "oxfmt",
  "stylelint",
  "fallow",
  "knip",
  "jscpd",
  "c8",
  "v8",
  "istanbul",
  "tsrs",
  "tsgolint",
  "deno-lint",
  "rustfmt",
  "clippy",
];

/**
 * Matches a comment that turns a check off for some code.
 * @hime5 msch.comment-directives.suppression
 */
export const SUPPRESSION: RegExp = pipe(
  [
    String.raw`\b(?:${Arr.join(TOOLS, "|")})[- ](?:disable|enable|ignore)\b`,
    String.raw`@ts-(?:ignore|expect-error|nocheck)\b`,
    String.raw`\b(?:gitleaks|betterleaks|h56m|trufflehog|detect-secrets)\s*:\s*allow`,
    String.raw`\bpragma:\s*allowlist`,
    String.raw`\bshellcheck\s+disable=`,
    String.raw`\bzizmor\s*:\s*ignore`,
    String.raw`\bactionlint\s*:\s*ignore`,
    String.raw`\bnosemgrep\b`,
    String.raw`\bnoqa\b`,
    String.raw`\btype:\s*ignore\b`,
  ],
  Arr.join("|"),
  (source) => new RegExp(source, "iu"),
);

/**
 * Finding text telling the author to fix the reported problem or the check instead of silencing it.
 * @hime5 msch.comment-directives.suppression-message
 */
export const SUPPRESSION_MESSAGE =
  "This comment turns a check off. Checks are not turned off in a repository that uses msch: fix what the check reports, or, when the check itself is wrong, fix the check in msch.";
