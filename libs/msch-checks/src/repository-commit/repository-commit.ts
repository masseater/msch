import { fileURLToPath } from "node:url";

import type { UserConfig } from "vite-plus";

/** @hime5 msch.repository-commit.commit-convention */
const COMMIT_CONVENTION = fileURLToPath(import.meta.resolve("@commitlint/config-conventional"));

/** @hime5 msch.repository-commit.commit-lint */
const COMMIT_LINT: NonNullable<UserConfig["commitlint"]> = { extends: [COMMIT_CONVENTION] };

export const commitLintConfig = (): NonNullable<UserConfig["commitlint"]> => COMMIT_LINT;
