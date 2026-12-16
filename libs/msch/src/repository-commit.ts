import { fileURLToPath } from "node:url";

import type { ToolSections } from "@r_masseater/vite-plus-adopt";

export type CommitlintSection = NonNullable<ToolSections["commitlint"]>;

/** @hime5 msch.repository-commit.commit-convention */
const COMMIT_CONVENTION = fileURLToPath(import.meta.resolve("@commitlint/config-conventional"));

/** @hime5 msch.repository-commit.commit-lint */
export const COMMIT_LINT: CommitlintSection = { extends: [COMMIT_CONVENTION] };
