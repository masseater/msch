import { DEPENDENCY_SECTION } from "@r_masseater/glossary";
import {
  CARGO_DEPENDENCY_TABLES,
  DEVIATION_SECTION,
  SELF_NAME,
} from "@r_masseater/msch-vocabulary";
import { fieldsOf, namedCatalogsOf, specifiedIn } from "@r_masseater/msch-workspace/package";
import { scopeOfName } from "@r_masseater/msch-workspace/registries";
import { readTomlProgram, tomlEntries } from "@r_masseater/msch-workspace/toml-entries";
import { Array as Arr, Option, pipe } from "effect";

type Specified = ReturnType<typeof specifiedIn>[number];
type TomlEntry = ReturnType<typeof tomlEntries>[number];

/** @hime5 msch.crate-tags.tag-key */
const TAG_KEY = "tag";

/** @hime5 msch.crate-tags.package-key */
const PACKAGE_KEY = "package";

/** @hime5 msch.crate-tags.workspace-key */
const WORKSPACE_KEY = "workspace";

/** @hime5 msch.crate-tags.target-key */
const TARGET_KEY = "target";

/** @hime5 msch.crate-tags.direct-depth */
const DIRECT_DEPTH = 3;

/** @hime5 msch.crate-tags.nested-depth */
const NESTED_DEPTH = 4;

/** @hime5 msch.crate-tags.target-depth */
const TARGET_DEPTH = 5;

/** @hime5 msch.crate-tags.start */
const START = 0;

/** @hime5 msch.crate-tags.shared-table-key */
const SHARED_TABLE_KEY = 1;

/** @hime5 msch.crate-tags.target-table-key */
const TARGET_TABLE_KEY = 2;

/** @hime5 msch.crate-tags.tag-segment */
const TAG_SEGMENT = 1;

/** @hime5 msch.crate-tags.path-separator */
const PATH_SEPARATOR = "\0";

/** @hime5 msch.crate-tags.crate-tag */
interface CrateTag {
  readonly crate: Option.Option<string>;
  readonly tag: string;
  readonly index: number;
}

const isOwn = ({ name }: Specified): boolean =>
  Option.exists(scopeOfName(name), (scope) => Option.contains(scopeOfName(SELF_NAME), scope));

/** @internal */
export const ownCatalogEntries = (manifest: unknown): readonly Specified[] => {
  const settings = fieldsOf(manifest);
  return pipe(
    [settings["catalog"], ...Arr.map(namedCatalogsOf(settings), ([, catalog]) => catalog)],
    Arr.flatMap(specifiedIn),
    Arr.filter(isOwn),
  );
};

const isDependencyTablePath = (path: readonly string[]): boolean => {
  const root = path[START] ?? "";
  if (path.length === DIRECT_DEPTH) {
    return Arr.contains(CARGO_DEPENDENCY_TABLES, root);
  }
  if (path.length === NESTED_DEPTH) {
    return (
      root === DEVIATION_SECTION.patch ||
      (root === WORKSPACE_KEY && path[SHARED_TABLE_KEY] === DEPENDENCY_SECTION.dependencies)
    );
  }
  if (path.length === TARGET_DEPTH) {
    return (
      root === TARGET_KEY && Arr.contains(CARGO_DEPENDENCY_TABLES, path[TARGET_TABLE_KEY] ?? "")
    );
  }
  return false;
};

const isDependencyTag = (path: readonly string[]): boolean =>
  Option.contains(Arr.last(path), TAG_KEY) && isDependencyTablePath(path);

const parentKeyOf = (path: readonly string[]): string =>
  Arr.join(Arr.dropRight(path, TAG_SEGMENT), PATH_SEPARATOR);

const packageOverridesIn = (entries: readonly TomlEntry[]): ReadonlyMap<string, string> => {
  const overrides = new Map<string, string>();
  for (const { path, pair } of entries) {
    if (
      Option.contains(Arr.last(path), PACKAGE_KEY) &&
      isDependencyTablePath(path) &&
      pair.value.type === "TOMLValue" &&
      pair.value.kind === "string"
    ) {
      overrides.set(parentKeyOf(path), pair.value.value);
    }
  }
  return overrides;
};

const crateTagOf =
  (overrides: ReadonlyMap<string, string>) =>
  ({ path, pair: { value } }: TomlEntry): Option.Option<CrateTag> => {
    if (!isDependencyTag(path) || value.type !== "TOMLValue" || value.kind !== "string") {
      return Option.none();
    }
    const crate = Option.fromNullishOr(overrides.get(parentKeyOf(path))).pipe(
      Option.orElse(() => Arr.last(Arr.dropRight(path, TAG_SEGMENT))),
    );
    return Option.some({ crate, tag: value.value, index: value.range[START] });
  };

/** @internal */
export const crateTagsIn = (source: string): readonly CrateTag[] => {
  const entries = pipe(
    readTomlProgram(source),
    Option.map(tomlEntries),
    Option.getOrElse((): readonly TomlEntry[] => []),
  );
  const overrides = packageOverridesIn(entries);
  return pipe(entries, Arr.map(crateTagOf(overrides)), Arr.getSomes);
};
