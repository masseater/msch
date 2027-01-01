import { TOOL_NAME } from "@r_masseater/msch-vocabulary";
import { cacheDirectoryOf } from "@r_masseater/repo-kit/repository-files";

/** @hime5 msch.cache-directory.msch-cache */
const MSCH_CACHE = cacheDirectoryOf(TOOL_NAME);

export const mschCache = (): readonly string[] => MSCH_CACHE;
