import type { WismConfig } from "@r_masseater/wism";
import {
  VERTICAL_SLICE_ARCHITECTURE,
  moduleTree,
  skill,
  structure,
  verticalSliceArchitecture,
} from "@r_masseater/wism/presets";
import { Array as Arr, Option, Predicate, Record as Rec, String as Str, pipe } from "effect";

/** @hime5 msch.structure-config.negation Prefix that marks an ignore pattern as re-including files, which the structure check cannot use. */
const NEGATION = "!";

const isIgnore = Predicate.not(Str.startsWith(NEGATION));

export interface StructureOptions {
  readonly members: readonly string[];
  readonly plugins: readonly string[];
  readonly kinds: Readonly<Record<string, string>>;
  readonly ignorePatterns: readonly string[];
}

const isSliced =
  (kinds: Readonly<Record<string, string>>) =>
  (directory: string): boolean =>
    Option.contains(Rec.get(kinds, directory), VERTICAL_SLICE_ARCHITECTURE);

/** @hime5 msch.structure-config.root Repository root as a member directory, whose nested glob would match every file. */
const ROOT = ".";

const withNested = (directory: string): readonly string[] =>
  pipe(
    [directory, `${directory}/**`],
    Arr.filter((path) => path !== `${ROOT}/**`),
  );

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
