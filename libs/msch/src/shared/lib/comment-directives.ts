import { Array as Arr, pipe } from "effect";

/** @hime5 msch.comment-directives.suppressing-tools Linters, formatters and coverage tools whose disable comments are recognized. */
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

/** @hime5 msch.comment-directives.suppression Matches a comment that turns a check off for some code. */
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

/** @hime5 msch.comment-directives.suppression-message Finding text telling the author to fix the reported problem or the check instead of silencing it. */
export const SUPPRESSION_MESSAGE =
  "This comment turns a check off. Checks are not turned off in a repository that uses msch: fix what the check reports, or, when the check itself is wrong, fix the check in msch.";
