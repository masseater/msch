import { recordsIn } from "@r_masseater/repo-kit/pass-records";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect } from "effect";

import { MSCH_CACHE } from "#/shared/lib/cache-directory.ts";

/**
 * Path inside the msch cache where the pass records of changed-file runs are kept.
 * @hime5 msch.records.changed-records-path
 */
const RECORDS = [...MSCH_CACHE, "changed"] as const;

/**
 * NUL character joining a command's arguments before hashing, since no argument can contain it and
 * so different commands never collide.
 * @hime5 msch.records.argument-separator
 */
const ARGUMENT_SEPARATOR = "\0";

/**
 * Reads the pass records kept for a command, under a name hashed from its arguments, so each
 * command remembers which files already passed.
 */
export const recordsOf = Effect.fn("recordsOf")(function* recordsOf(
  root: string,
  command: readonly string[],
) {
  const files = yield* RepositoryFiles;
  const name = yield* files.hash(Arr.join(command, ARGUMENT_SEPARATOR));
  return yield* recordsIn(files.join(root, ...RECORDS, name));
});
