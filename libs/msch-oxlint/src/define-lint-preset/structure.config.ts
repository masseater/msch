import { moduleTree, skill, structure } from "@r_masseater/wism-rules";
import { Array as Arr, Predicate, String as Str, pipe } from "effect";

/** @hime5 msch.structure-config.negation */
const NEGATION = "!";

const isIgnore = Predicate.not(Str.startsWith(NEGATION));

/** @hime5 msch.structure-config.structure-options */
export interface StructureOptions {
  readonly members: readonly string[];
  readonly plugins: readonly string[];
  readonly crates: readonly string[];
  readonly ignorePatterns: readonly string[];
}

const optionalTree = (
  paths: readonly string[],
  options: Omit<NonNullable<Parameters<typeof moduleTree>[0]>, "paths"> = {},
): readonly ReturnType<typeof moduleTree>[] => {
  if (Arr.isReadonlyArrayNonEmpty(paths)) {
    return [moduleTree({ paths, ...options })];
  }
  return [];
};

export const structureOf = ({
  members,
  plugins,
  crates,
  ignorePatterns,
}: StructureOptions): ReturnType<typeof structure> =>
  structure({
    kinds: [
      ...optionalTree(members),
      ...optionalTree(plugins, { dir: "" }),
      ...optionalTree(crates, { language: "rust" }),
      skill(),
    ],
    ignores: pipe(ignorePatterns, Arr.filter(isIgnore)),
  });
