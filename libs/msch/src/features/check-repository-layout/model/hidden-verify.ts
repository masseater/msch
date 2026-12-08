import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Effect, Option } from "effect";

import {
  workspaceConfigOf,
  workspaceDirectories,
  VERIFY_TASK,
  definesTask,
  hasVerifyTask,
} from "#/shared/workspace/index.ts";

/** @hime5 msch.hidden-verify.rule Rule name under which a verify task defined outside a workspace's config file is reported. */
const RULE: RuleName = "hidden-verify";

/** @hime5 msch.hidden-verify.config-file Workspace config file where the verify task must be written. */
const CONFIG_FILE = "vite.config.ts";

/** @hime5 msch.hidden-verify.first Line and column at which a hidden verify task is reported. */
const FIRST = 1;

/** @hime5 msch.hidden-verify.read-concurrency How many workspace configs are read at once. */
const READ_CONCURRENCY = 8;

const problemIn = Effect.fn("problemIn")(function* problemIn(root: string, directory: string) {
  const config = yield* workspaceConfigOf(root, directory);
  if (Option.isNone(config)) {
    return Option.none<Problem>();
  }
  const { file, program } = config.value;
  if (definesTask(VERIFY_TASK)(program)) {
    return Option.none<Problem>();
  }
  const verified = yield* hasVerifyTask(file);
  return Option.some<Problem>({
    file,
    line: FIRST,
    column: FIRST,
    rule: RULE,
    message: `${directory} gets its verify task from code outside ${CONFIG_FILE}. The root verify reads ${CONFIG_FILE} without running it, so it never runs this verify. Write run.tasks.verify in ${directory}/${CONFIG_FILE}.`,
  }).pipe(Option.filter(() => verified));
});

/** @internal */
export const checkHiddenVerify = Effect.fn("checkHiddenVerify")(function* checkHiddenVerify(
  root: string,
) {
  const directories = yield* workspaceDirectories(root);
  const found = yield* Effect.forEach(directories, (directory) => problemIn(root, directory), {
    concurrency: READ_CONCURRENCY,
  });
  return Arr.getSomes(found);
});
