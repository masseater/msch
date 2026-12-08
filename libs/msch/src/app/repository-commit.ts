import { fileURLToPath } from "node:url";

import { RuleConfigSeverity } from "@commitlint/types";
import type { ToolSections } from "@r_masseater/vite-plus-adopt";
import { Option, pipe } from "effect";

export interface CommitOptions {
  readonly subjectScripts: readonly string[];
}

export type CommitlintSection = NonNullable<ToolSections["commitlint"]>;

/** @hime5 msch.repository-commit.commit-convention Installed path of the conventional commits preset that commit messages follow. */
const COMMIT_CONVENTION = fileURLToPath(import.meta.resolve("@commitlint/config-conventional"));

/** @hime5 msch.repository-commit.commit-lint Commitlint base settings that extend the conventional commits preset. */
export const COMMIT_LINT = { extends: [COMMIT_CONVENTION] };

/** @hime5 msch.repository-commit.subject-script Rule that requires commit subjects to be written in given Unicode scripts. */
export const SUBJECT_SCRIPT = "subject-script";

/** @hime5 msch.repository-commit.japanese-scripts Scripts a commit subject must use by default, so subjects are written in Japanese. */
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
