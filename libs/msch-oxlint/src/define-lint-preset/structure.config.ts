import { colocation, moduleTree, skill, structure } from "@r_masseater/wism-rules";
import { Array as Arr, Predicate, String as Str, pipe } from "effect";

type WismSettings = ReturnType<typeof structure>;

/** @hime5 msch.structure-config.rust-tree */
const RUST_TREE = { language: "rust" } as const;

/** @hime5 msch.structure-config.negation */
const NEGATION = "!";

const isIgnore = Predicate.not(Str.startsWith(NEGATION));

/** @hime5 msch.structure-config.structure-options */
export interface StructureOptions {
  readonly members: readonly string[];
  readonly plugins: readonly string[];
  readonly packagedPlugins: readonly string[];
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

/** @hime5 msch.structure-config.without-crates */
const WITHOUT_CRATES: NonNullable<WismSettings["rules"]> = {
  "structure/entry-reexport-only": "off",
};

const colocationOf = (
  trees: readonly unknown[],
  crates: readonly string[],
): readonly WismSettings[] => {
  if (Arr.isReadonlyArrayEmpty(trees)) {
    return [];
  }
  if (Arr.isReadonlyArrayEmpty(crates)) {
    return [{ extends: [colocation()], rules: WITHOUT_CRATES }];
  }
  return [colocation()];
};

export const structureOf = ({
  members,
  plugins,
  packagedPlugins,
  crates,
  ignorePatterns,
}: StructureOptions): WismSettings => {
  const trees = [
    ...optionalTree([...members, ...packagedPlugins]),
    ...optionalTree(plugins, { dir: "" }),
    ...optionalTree(crates, RUST_TREE),
  ];
  return {
    extends: [structure({ kinds: [...trees, skill()] }), ...colocationOf(trees, crates)],
    ignores: pipe(ignorePatterns, Arr.filter(isIgnore)),
  };
};
