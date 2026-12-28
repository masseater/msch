import {
  keyName,
  programOf,
  runTasksIn,
  workspaceConfigOf,
} from "@r_masseater/msch-workspace/workspace";
import { Array as Arr, Effect, Option, pipe } from "effect";

import { ghApiLookup, repositoryOf } from "./existence.ts";
import { ROOT } from "./release-package.ts";
import { checkedOutCommit } from "./verified.ts";

/** @hime5 msch.added-tasks.read-raw */
const READ_RAW = ["-H", "Accept: application/vnd.github.raw+json"];

const declaredIn = (program: unknown): readonly string[] =>
  pipe(
    runTasksIn(program),
    Arr.map(({ key }) => keyName(key)),
  );

const programAt = Effect.fn(function* programAt(commit: string, file: string) {
  const repository = yield* repositoryOf;
  const text = yield* ghApiLookup(`repos/${repository}/contents/${file}?ref=${commit}`, READ_RAW);
  return yield* programOf(
    file,
    Option.getOrElse(text, () => ""),
  );
});

/** @internal */
export const tasksAddedSince = Effect.fn(function* tasksAddedSince(
  commit: string,
  directory: string,
) {
  const config = yield* workspaceConfigOf(ROOT, directory);
  const head = yield* checkedOutCommit;
  if (Option.isNone(config) || commit === head) {
    return [];
  }
  const { file, program } = config.value;
  const before = yield* programAt(commit, file);
  return Arr.difference(declaredIn(program), declaredIn(before));
});
