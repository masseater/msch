import { PLUGIN_DEFINITION_FILE } from "@r_masseater/msch-vocabulary";
import { moduleTree, skill, structure } from "@r_masseater/wism-rules";
import { Array as Arr, Predicate, String as Str, pipe } from "effect";

/** @hime5 msch.structure-config.negation */
const NEGATION = "!";

/** @hime5 msch.structure-config.packaged-plugin-placement */
const PACKAGED_PLUGIN_PLACEMENT =
  "sits outside src/. Put every module of a plugin published to npm under src/ as a module; only plugin.ts, bin/, *.config.ts, alchemy.*.ts and *.d.ts may stay at the workspace root.";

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

const packagedPluginTree = (
  tree: ReturnType<typeof moduleTree>,
): ReturnType<typeof moduleTree> => ({
  ...tree,
  placements: pipe(
    tree.placements ?? [],
    Arr.map(({ files, allow }) => ({
      files,
      allow: [...allow, PLUGIN_DEFINITION_FILE],
      message: PACKAGED_PLUGIN_PLACEMENT,
    })),
  ),
});

export const structureOf = ({
  members,
  plugins,
  packagedPlugins,
  crates,
  ignorePatterns,
}: StructureOptions): ReturnType<typeof structure> =>
  structure({
    kinds: [
      ...optionalTree(members),
      ...optionalTree(plugins, { dir: "" }),
      ...pipe(optionalTree(packagedPlugins), Arr.map(packagedPluginTree)),
      ...optionalTree(crates, { language: "rust" }),
      skill(),
    ],
    ignores: pipe(ignorePatterns, Arr.filter(isIgnore)),
  });
