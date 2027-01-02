import { VITE_CONFIG_FILE } from "@r_masseater/glossary";
import { positionOf } from "@r_masseater/msch-workspace/text-position";
import { stringsIn, workspaceDirectories } from "@r_masseater/msch-workspace/workspace";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";
import { parse } from "vite-plus";

type FoundString = ReturnType<typeof stringsIn>[number];

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.root-workspace-paths.rule */
const RULE: RuleName = "root-workspace-path";

/** @hime5 msch.root-workspace-paths.path-character */
const PATH_CHARACTER = /[\w.@/-]/u;

/** @hime5 msch.root-workspace-paths.name-character */
const NAME_CHARACTER = /[\w.@-]/u;

/** @hime5 msch.root-workspace-paths.start */
const START = 0;

/** @hime5 msch.root-workspace-paths.head */
const HEAD = 1;

/** @hime5 msch.root-workspace-paths.character-width */
const CHARACTER_WIDTH = 1;

const isBoundary = (character: string, allowed: RegExp): boolean =>
  character === "" || !allowed.test(character);

const mentions =
  (directory: string) =>
  (text: string): boolean => {
    const parts = Str.split(text, directory);
    return pipe(
      Arr.drop(parts, HEAD),
      Arr.some((after, index) => {
        const before = parts[index] ?? "";
        const previous = Str.slice(before.length - CHARACTER_WIDTH)(before);
        const following = Str.slice(START, CHARACTER_WIDTH)(after);
        return (
          isBoundary(previous, PATH_CHARACTER) &&
          (following === "/" || isBoundary(following, NAME_CHARACTER))
        );
      }),
    );
  };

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
        message: `${directory} is a workspace. The root ${VITE_CONFIG_FILE} holds what applies to every workspace, so move what only ${directory} needs into ${directory}/${VITE_CONFIG_FILE}: its presets, its pack or its tasks. Lint rules stay in the root one, in a preset whose overrides name files by what they are.`,
      })),
    );

/** @internal */
export const checkRootWorkspacePaths = Effect.fn(function* checkRootWorkspacePaths(root: string) {
  const files = yield* RepositoryFiles;
  const file = files.join(root, VITE_CONFIG_FILE);
  const source = yield* files.readFile(file);
  if (Option.isNone(source)) {
    return [];
  }
  const directories = yield* workspaceDirectories(root);
  const parsed = yield* Effect.promise(() => parse(file, source.value, { lang: "ts" }));
  return pipe(stringsIn(parsed.program), Arr.flatMap(problemsIn(file, source.value, directories)));
});
