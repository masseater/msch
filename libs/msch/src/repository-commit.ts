import { fileURLToPath } from "node:url";

import { RuleConfigSeverity } from "@commitlint/types";
import type { ToolSections } from "@r_masseater/vite-plus-adopt";
import { Option, pipe } from "effect";

/** @hime5 msch.repository-commit.commit-options */
export interface CommitOptions {
  readonly subjectScripts: readonly string[];
}

/** @hime5 msch.repository-commit.commitlint-section */
export type CommitlintSection = NonNullable<ToolSections["commitlint"]>;

/** @hime5 msch.repository-commit.commit-convention */
const COMMIT_CONVENTION = fileURLToPath(import.meta.resolve("@commitlint/config-conventional"));

/** @hime5 msch.repository-commit.commit-lint */
export const COMMIT_LINT = { extends: [COMMIT_CONVENTION] };

/** @hime5 msch.repository-commit.subject-script */
export const SUBJECT_SCRIPT = "subject-script";

/** @hime5 msch.repository-commit.japanese-scripts */
const JAPANESE_SCRIPTS: readonly string[] = ["Hiragana", "Katakana", "Han"];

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
