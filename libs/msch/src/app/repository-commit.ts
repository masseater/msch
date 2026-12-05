import { fileURLToPath } from "node:url";

import { RuleConfigSeverity } from "@commitlint/types";
import type { ToolSections } from "@r_masseater/vite-plus-adopt";
import { Option, pipe } from "effect";

export interface CommitOptions {
  readonly subjectScripts: readonly string[];
}

export type CommitlintSection = NonNullable<ToolSections["commitlint"]>;

const COMMIT_CONVENTION = fileURLToPath(import.meta.resolve("@commitlint/config-conventional"));

export const COMMIT_LINT = { extends: [COMMIT_CONVENTION] };

export const SUBJECT_SCRIPT = "subject-script";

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
