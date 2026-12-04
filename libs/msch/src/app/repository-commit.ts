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

export const commitlintOf = (commit: CommitOptions | undefined): CommitlintSection =>
  pipe(
    Option.fromUndefinedOr(commit),
    Option.match({
      onNone: (): CommitlintSection => COMMIT_LINT,
      onSome: ({ subjectScripts }): CommitlintSection => ({
        ...COMMIT_LINT,
        rules: { [SUBJECT_SCRIPT]: [RuleConfigSeverity.Error, "always", [...subjectScripts]] },
      }),
    }),
  );
