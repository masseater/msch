import { fileURLToPath } from "node:url";

import { RuleConfigSeverity } from "@commitlint/types";
import type { ToolSections } from "@r_masseater/vite-plus-adopt";
import { Option, pipe } from "effect";

/**
 * Commit message settings a repository can change, such as which scripts subjects must be written
 * in.
 */
export interface CommitOptions {
  readonly subjectScripts: readonly string[];
}

/** The commitlint section of the Vite+ config. */
export type CommitlintSection = NonNullable<ToolSections["commitlint"]>;

/**
 * Installed path of the conventional commits preset that commit messages follow.
 * @hime5 msch.repository-commit.commit-convention
 */
const COMMIT_CONVENTION = fileURLToPath(import.meta.resolve("@commitlint/config-conventional"));

/**
 * Commitlint base settings that extend the conventional commits preset.
 * @hime5 msch.repository-commit.commit-lint
 */
export const COMMIT_LINT = { extends: [COMMIT_CONVENTION] };

/**
 * Rule that requires commit subjects to be written in given Unicode scripts.
 * @hime5 msch.repository-commit.subject-script
 */
export const SUBJECT_SCRIPT = "subject-script";

/**
 * Scripts a commit subject must use by default, so subjects are written in Japanese.
 * @hime5 msch.repository-commit.japanese-scripts
 */
const JAPANESE_SCRIPTS: readonly string[] = ["Hiragana", "Katakana", "Han"];

/**
 * Builds the commitlint section, requiring subjects in the repository's scripts or Japanese by
 * default.
 */
export const commitlintOf = (commit: CommitOptions | undefined): CommitlintSection => {
  const subjectScripts = pipe(
    Option.fromUndefinedOr(commit),
    Option.match({
      onNone: () => JAPANESE_SCRIPTS,
      onSome: (options) => options.subjectScripts,
    }),
  );
  return {
    ...COMMIT_LINT,
    rules: { [SUBJECT_SCRIPT]: [RuleConfigSeverity.Error, "always", [...subjectScripts]] },
  };
};
