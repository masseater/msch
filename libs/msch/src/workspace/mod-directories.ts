import { modDirectoriesOf } from "@r_masseater/node-repo/plugin-kit";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Effect, Option } from "effect";

/** @hime5 msch.mod-directories.hooks-file */
const HOOKS_FILE = "hooks/hooks.json";

/** @internal */
export const modDirectories = Effect.fn("modDirectories")(function* modDirectories(
  directory: string,
) {
  const files = yield* RepositoryFiles;
  const hooks = yield* files.readFile(files.join(directory, HOOKS_FILE));
  return Option.match(hooks, { onNone: (): readonly string[] => [], onSome: modDirectoriesOf });
});
