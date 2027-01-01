import { problemAtIndex } from "@r_masseater/msch-workspace/text-position";
import {
  configObjectsIn,
  workspaceConfigOf,
  workspaceProjects,
} from "@r_masseater/msch-workspace/workspace";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Effect, Option, pipe } from "effect";

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];
type ConfigObject = ReturnType<typeof configObjectsIn>[number];

/** @hime5 msch.config-file.root-directory */
const ROOT_DIRECTORY = ".";

/** @hime5 msch.config-file.read-concurrency */
const READ_CONCURRENCY = 16;

/** @hime5 msch.config-file.config-file */
export interface ConfigFile {
  readonly directory: string;
  readonly isRoot: boolean;
  readonly isPrivate: boolean;
  readonly file: string;
  readonly source: string;
  readonly program: unknown;
  readonly objects: readonly ConfigObject[];
}

const configFileIn = Effect.fn(function* configFileIn(
  root: string,
  place: Pick<ConfigFile, "directory" | "isRoot" | "isPrivate">,
) {
  const config = yield* workspaceConfigOf(root, place.directory);
  return pipe(
    config,
    Option.map((found): ConfigFile => ({
      directory: place.directory,
      isRoot: place.isRoot,
      isPrivate: place.isPrivate,
      file: found.file,
      source: found.source,
      program: found.program,
      objects: configObjectsIn(found.program),
    })),
  );
});

/** @internal */
export const configFiles = Effect.fn(function* configFiles(root: string) {
  const projects = yield* workspaceProjects(root);
  const places = [
    { directory: ROOT_DIRECTORY, isRoot: true, isPrivate: true },
    ...pipe(
      projects,
      Arr.map(({ directory, published }) => ({ directory, isRoot: false, isPrivate: !published })),
    ),
  ];
  const found = yield* Effect.forEach(places, (place) => configFileIn(root, place), {
    concurrency: READ_CONCURRENCY,
  });
  return Arr.getSomes(found);
});

/** @internal */
export const problemIn =
  (rule: RuleName) =>
  ({
    file,
    source,
  }: Pick<ConfigFile, "file" | "source">): ((index: number, message: string) => Problem) =>
    problemAtIndex(rule)(file, source);
