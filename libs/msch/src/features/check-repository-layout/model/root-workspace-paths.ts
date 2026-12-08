import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";
import { parse } from "vite-plus";

import { positionOf } from "#/shared/lib/text-position.ts";
import { stringsIn, workspaceDirectories } from "#/shared/workspace/index.ts";
import type { FoundString } from "#/shared/workspace/index.ts";

/**
 * Rule that the root Vite config does not name workspace paths, which belong in each workspace's
 * own config.
 * @hime5 msch.root-workspace-paths.rule
 */
const RULE: RuleName = "root-workspace-path";

/**
 * Root config file that is checked.
 * @hime5 msch.root-workspace-paths.config-file
 */
const CONFIG_FILE = "vite.config.ts";

/**
 * Characters that continue a path, so a match inside a longer path is not a mention.
 * @hime5 msch.root-workspace-paths.path-character
 */
const PATH_CHARACTER = /[\w.@/-]/u;

/**
 * Characters that continue a name, so a longer directory name is not a mention.
 * @hime5 msch.root-workspace-paths.name-character
 */
const NAME_CHARACTER = /[\w.@-]/u;

/**
 * Index of the character just after a match.
 * @hime5 msch.root-workspace-paths.first
 */
const FIRST = 0;

/**
 * Skips the text before the first match.
 * @hime5 msch.root-workspace-paths.next
 */
const NEXT = 1;

/** Tells whether a character ends a path or name. */
const isBoundary = (character: string, allowed: RegExp): boolean =>
  character === "" || !allowed.test(character);

/** Tells whether a text names a workspace directory as a whole path. */
const mentions =
  (directory: string) =>
  (text: string): boolean => {
    const parts = Str.split(text, directory);
    return pipe(
      Arr.drop(parts, NEXT),
      Arr.some((after, index) => {
        const before = parts[index] ?? "";
        const previous = Str.slice(before.length - NEXT)(before);
        const following = Str.slice(FIRST, NEXT)(after);
        return (
          isBoundary(previous, PATH_CHARACTER) &&
          (following === "/" || isBoundary(following, NAME_CHARACTER))
        );
      }),
    );
  };

/** Reports each workspace directory a string of the root config names. */
const problemsIn =
  (file: string, source: string, directories: readonly string[]) =>
  (found: FoundString): readonly Problem[] =>
    pipe(
      directories,
      Arr.filter((directory) => mentions(directory)(found.text)),
      Arr.map((directory): Problem => ({
        file,
        ...positionOf(source)(found.start),
        rule: RULE,
        message: `${directory} is a workspace. The root ${CONFIG_FILE} holds what applies to every workspace, so move what only ${directory} needs into ${directory}/${CONFIG_FILE}: msch.lint, msch.devDependencies or its verify task.`,
      })),
    );

/**
 * Finds workspace paths written in the root Vite config.
 * @internal
 */
export const checkRootWorkspacePaths = Effect.fn("checkRootWorkspacePaths")(
  function* checkRootWorkspacePaths(root: string) {
    const files = yield* RepositoryFiles;
    const file = files.join(root, CONFIG_FILE);
    const source = yield* files.readFile(file);
    if (Option.isNone(source)) {
      return [];
    }
    const directories = yield* workspaceDirectories(root);
    const parsed = yield* Effect.promise(() => parse(file, source.value, { lang: "ts" }));
    return pipe(
      stringsIn(parsed.program),
      Arr.flatMap(problemsIn(file, source.value, directories)),
    );
  },
);
