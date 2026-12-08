import { recordsIn } from "@r_masseater/repo-kit/pass-records";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect } from "effect";

import { MSCH_CACHE } from "#/shared/lib/cache-directory.ts";

/** @hime5 msch.records.changed-records-path */
const RECORDS = [...MSCH_CACHE, "changed"] as const;

/** @hime5 msch.records.argument-separator */
const ARGUMENT_SEPARATOR = "\0";

export const recordsOf = Effect.fn("recordsOf")(function* recordsOf(
  root: string,
  command: readonly string[],
) {
  const files = yield* RepositoryFiles;
  const name = yield* files.hash(Arr.join(command, ARGUMENT_SEPARATOR));
  return yield* recordsIn(files.join(root, ...RECORDS, name));
});
