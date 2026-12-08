import { cacheDirectoryOf } from "@r_masseater/repo-kit/repository-files";

import { TOOL_NAME } from "#/shared/lib/tool-name.ts";

/** @hime5 msch.cache-directory.msch-cache Folder where msch keeps downloaded and built files between runs. */
export const MSCH_CACHE = cacheDirectoryOf(TOOL_NAME);
