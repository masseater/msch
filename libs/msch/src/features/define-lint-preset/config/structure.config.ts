import type { WismConfig } from "@r_masseater/wism";
import {
  VERTICAL_SLICE_ARCHITECTURE,
  moduleTree,
  skill,
  structure,
  verticalSliceArchitecture,
} from "@r_masseater/wism/presets";
import { Array as Arr, Option, Predicate, Record as Rec, String as Str, pipe } from "effect";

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

export const structureOf = ({
  members,
  plugins,
  kinds,
  ignorePatterns,
}: StructureOptions): WismConfig => {
  const sliced = isSliced(kinds);
  const slices = pipe(members, Arr.filter(sliced));
  const trees = pipe(members, Arr.filter(Predicate.not(sliced)));
  return structure({
    kinds: [
      verticalSliceArchitecture({ paths: slices }),
      moduleTree({ paths: trees }),
      moduleTree({ paths: plugins, dir: "" }),
      moduleTree({ language: "rust" }),
      skill(),
    ],
    ignores: pipe(ignorePatterns, Arr.filter(isIgnore)),
  });
};
