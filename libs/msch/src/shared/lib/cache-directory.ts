import { cacheDirectoryOf } from "@r_masseater/repo-kit/repository-files";

import { TOOL_NAME } from "#/shared/lib/tool-name.ts";

/**
 * Folder where msch keeps downloaded and built files between runs.
 * @hime5 msch.cache-directory.msch-cache
 */
export const MSCH_CACHE = cacheDirectoryOf(TOOL_NAME);
