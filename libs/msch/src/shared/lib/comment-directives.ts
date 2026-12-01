import { Array as Arr, pipe } from "effect";

export const COMMENT_DIRECTIVES: readonly string[] = [
  String.raw`\* @internal \*?$`,
  String.raw`\* @msch \S+ \*?$`,
  String.raw`\* @stability (?:experimental|unstable) \*?$`,
  String.raw`shellcheck (?:source|shell)=`,
  String.raw`exit: \S`,
  "> statement-breakpoint$",
  "/ <reference (?:types|path|lib)=",
];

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

export const SUPPRESSION_MESSAGE =
  "This comment turns a check off. Checks are not turned off in a repository that uses msch: fix what the check reports, or, when the check itself is wrong, fix the check in msch.";
