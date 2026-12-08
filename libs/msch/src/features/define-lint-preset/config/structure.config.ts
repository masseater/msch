import type { WismConfig } from "@r_masseater/wism";
import {
  VERTICAL_SLICE_ARCHITECTURE,
  moduleTree,
  skill,
  structure,
  verticalSliceArchitecture,
} from "@r_masseater/wism/presets";
import { Array as Arr, Option, Predicate, Record as Rec, String as Str, pipe } from "effect";

/**
 * Prefix that marks an ignore pattern as re-including files, which the structure check cannot use.
 * @hime5 msch.structure-config.negation
 */
const NEGATION = "!";

/** Keeps ignore patterns that exclude files and drops the negated ones. */
const isIgnore = Predicate.not(Str.startsWith(NEGATION));

/**
 * Workspaces, plugin directories, their declared kinds and ignore patterns of a repository, from
 * which its structure rules are built.
 */
export interface StructureOptions {
  readonly members: readonly string[];
  readonly plugins: readonly string[];
  readonly kinds: Readonly<Record<string, string>>;
  readonly ignorePatterns: readonly string[];
}

/** Tells whether a workspace declares vertical slice architecture as its kind. */
const isSliced =
  (kinds: Readonly<Record<string, string>>) =>
  (directory: string): boolean =>
    Option.contains(Rec.get(kinds, directory), VERTICAL_SLICE_ARCHITECTURE);

/**
 * Repository root as a member directory, whose nested glob would match every file.
 * @hime5 msch.structure-config.root
 */
const ROOT = ".";

/** Globs for a member directory and everything below it, leaving out the root's nested glob. */
const withNested = (directory: string): readonly string[] =>
  pipe(
    [directory, `${directory}/**`],
    Arr.filter((path) => path !== `${ROOT}/**`),
  );

/**
 * Builds the wism structure config, applying vertical slices to sliced workspaces and module trees
 * to the rest, plugins and skills, and giving each Rust crate the kind of the workspace it sits in.
 */
export const structureOf = ({
  members,
  plugins,
  kinds,
  ignorePatterns,
}: StructureOptions): WismConfig => {
  const sliced = isSliced(kinds);
  const slices = pipe(members, Arr.filter(sliced));
  const trees = pipe(members, Arr.filter(Predicate.not(sliced)));
  const sliceCrates = pipe(slices, Arr.flatMap(withNested));
  const treeCrates = pipe(trees, Arr.flatMap(withNested));
  return structure({
    kinds: [
      verticalSliceArchitecture({ paths: slices }),
      verticalSliceArchitecture({ paths: sliceCrates, language: "rust" }),
      moduleTree({ paths: trees }),
      moduleTree({ paths: plugins, dir: "" }),
      moduleTree({ paths: treeCrates, language: "rust" }),
      skill(),
    ],
    ignores: pipe(ignorePatterns, Arr.filter(isIgnore)),
  });
};
