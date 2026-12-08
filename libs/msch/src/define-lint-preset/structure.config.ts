import type { WismConfig } from "@r_masseater/wism";
import { moduleTree, skill, structure } from "@r_masseater/wism/presets";
import { Array as Arr, Predicate, String as Str, pipe } from "effect";

/** @hime5 msch.structure-config.negation */
const NEGATION = "!";

const isIgnore = Predicate.not(Str.startsWith(NEGATION));

/** @hime5 msch.structure-config.structure-options */
export interface StructureOptions {
  readonly members: readonly string[];
  readonly plugins: readonly string[];
  readonly ignorePatterns: readonly string[];
}

/** @hime5 msch.structure-config.root */
const ROOT = ".";

const withNested = (directory: string): readonly string[] =>
  pipe(
    [directory, `${directory}/**`],
    Arr.filter((path) => path !== `${ROOT}/**`),
  );

export const structureOf = ({ members, plugins, ignorePatterns }: StructureOptions): WismConfig => {
  const crates = pipe(members, Arr.flatMap(withNested));
  return structure({
    kinds: [
      moduleTree({ paths: members }),
      moduleTree({ paths: plugins, dir: "" }),
      moduleTree({ paths: crates, language: "rust" }),
      skill(),
    ],
    ignores: pipe(ignorePatterns, Arr.filter(isIgnore)),
  });
};
