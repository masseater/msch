import { DEPENDENCY_SECTION } from "@r_masseater/glossary";
import { SPECIFIER_PROTOCOL } from "@r_masseater/msch-vocabulary";
import { specifiedIn } from "@r_masseater/msch-workspace/package";
import { decodePackageJson } from "@r_masseater/pnpm-files/npm";
import { Array as Arr, HashMap, Option, String as Str, pipe } from "effect";

type Specified = ReturnType<typeof specifiedIn>[number];

/** @hime5 msch.published-dependencies.unversioned */
const UNVERSIONED = "0.0.0";

const SECTIONS = [
  DEPENDENCY_SECTION.dependencies,
  DEPENDENCY_SECTION.optionalDependencies,
] as const;

/**
 * @hime5 msch.published-dependencies.package-entry
 * @internal
 */
export interface PackageEntry {
  readonly file: string;
  readonly name: string;
  readonly version: string;
  readonly text: string;
  readonly specified: readonly Specified[];
}

/** @internal */
export const packageAt = (file: string, text: string): Option.Option<PackageEntry> =>
  pipe(
    decodePackageJson(text),
    Option.filter((manifest) => manifest.private !== true),
    Option.flatMap((manifest) =>
      Option.all({
        name: Option.fromUndefinedOr(manifest.name),
        version: Option.fromUndefinedOr(manifest.version),
      }).pipe(
        Option.filter(({ version }) => version !== UNVERSIONED),
        Option.map(({ name, version }): PackageEntry => ({
          file,
          name,
          version,
          text,
          specified: pipe(
            SECTIONS,
            Arr.flatMap((section) => specifiedIn(manifest[section])),
          ),
        })),
      ),
    ),
  );

/** @internal */
export const isSiblingSpecifier = ({ specifier }: Specified): boolean =>
  Str.startsWith(SPECIFIER_PROTOCOL.workspace)(specifier);

/** @internal */
export const rangeOf = (
  catalog: HashMap.HashMap<string, string>,
  { name, specifier }: Specified,
): Option.Option<string> => {
  if (Str.startsWith(SPECIFIER_PROTOCOL.catalog)(specifier)) {
    return HashMap.get(catalog, name);
  }
  return Option.some(specifier);
};
