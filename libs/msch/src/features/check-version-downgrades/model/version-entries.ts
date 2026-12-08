import { Array as Arr, Option, Record as Rec, Schema, String as Str, pipe } from "effect";
import { getStaticTOMLValue, parseTOML } from "toml-eslint-parser";
import { parse } from "yaml";

import { fieldsOf, namedCatalogsOf } from "#/shared/package/index.ts";
import type { Fields } from "#/shared/package/index.ts";

/** One pinned version in a file, with the key that identifies it across commits. */
export interface VersionEntry {
  readonly key: string;
  readonly name: string;
  readonly spec: string;
}

/**
 * Manifest sections that pin versions of dependencies or engines.
 * @hime5 msch.version-entries.manifest-sections
 */
const MANIFEST_SECTIONS = ["dependencies", "devDependencies", "optionalDependencies", "engines"];

/**
 * Cargo manifest sections that pin versions of crates.
 * @hime5 msch.version-entries.cargo-sections
 */
const CARGO_SECTIONS = ["dependencies", "dev-dependencies", "build-dependencies"];

/** Reads JSON text. */
const decodeJson = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Unknown));

/** Reads a value as a string. */
const decodeString = Schema.decodeUnknownOption(Schema.String);

/** Reads a dependency written as an object with a version. */
const decodeVersioned = Schema.decodeUnknownOption(Schema.Struct({ version: Schema.String }));

/** Reads a version written as a string or as an object with a version. */
const decodeSpec = (value: unknown): Option.Option<string> =>
  Option.orElse(decodeString(value), () =>
    Option.map(decodeVersioned(value), ({ version }) => version),
  );

/** Shape of the packageManager field, a name and version. */
const PackageManager = Schema.String.check(Schema.isPattern(/^[^@]+@[^+]+/u));

/** Reads the packageManager field. */
const decodePackageManager = Schema.decodeUnknownOption(PackageManager);

/** Reads one field of an object. */
const fieldOf =
  (name: string) =>
  (value: unknown): unknown =>
    fieldsOf(value)[name];

/** Lists the versions one section pins. */
const entriesIn =
  (section: string) =>
  (held: unknown): readonly VersionEntry[] =>
    pipe(
      Rec.toEntries(fieldsOf(held)),
      Arr.flatMap(([name, value]) =>
        pipe(
          decodeSpec(value),
          Option.map((spec) => ({ key: `${section}:${name}`, name, spec })),
          Option.toArray,
        ),
      ),
    );

/** Lists the versions several sections pin. */
const sectionsIn =
  (sections: readonly string[]) =>
  (fields: Fields): readonly VersionEntry[] =>
    pipe(
      sections,
      Arr.flatMap((section) => entriesIn(section)(fields[section])),
    );

/** Lists the package manager version a manifest pins. */
const packageManagerOf = (value: unknown): readonly VersionEntry[] =>
  pipe(
    decodePackageManager(value),
    Option.map((raw) => {
      const [name, version = ""] = Str.split(raw, "@");
      return { key: `packageManager:${name}`, name, spec: version };
    }),
    Option.toArray,
  );

/** Lists every version a package manifest pins. */
export const manifestEntries = (text: string): readonly VersionEntry[] => {
  const manifest = decodeJson(text).pipe(Option.getOrUndefined, fieldsOf);
  return [
    ...sectionsIn(MANIFEST_SECTIONS)(manifest),
    ...packageManagerOf(manifest["packageManager"]),
  ];
};

/** Lists the versions the named catalogs of a pnpm settings file pin. */
const catalogsIn = (settings: Fields): readonly VersionEntry[] =>
  pipe(
    namedCatalogsOf(settings),
    Arr.flatMap(([name, catalog]) => entriesIn(`catalogs.${name}`)(catalog)),
  );

/** Lists every version a pnpm workspace file pins: catalogs and overrides. */
export const workspaceEntries = (text: string): readonly VersionEntry[] => {
  const settings = Option.liftThrowable(() => parse(text) as unknown)().pipe(
    Option.getOrUndefined,
    fieldsOf,
  );
  return [...sectionsIn(["catalog", "overrides"])(settings), ...catalogsIn(settings)];
};

/** Reads TOML text as an object, or an empty one when it does not parse. */
const parseToml = (text: string): Fields =>
  pipe(
    Option.liftThrowable(() => getStaticTOMLValue(parseTOML(text)))(),
    Option.map(fieldsOf),
    Option.getOrElse(() => ({})),
  );

/** Lists one version under a key, if one is written. */
const singleEntry = (key: string, value: unknown): readonly VersionEntry[] =>
  pipe(
    decodeSpec(value),
    Option.map((spec) => ({ key, name: key, spec })),
    Option.toArray,
  );

/** Lists every version a Cargo manifest pins, including the Rust version. */
export const cargoEntries = (text: string): readonly VersionEntry[] => {
  const cargo = parseToml(text);
  return [
    ...sectionsIn(CARGO_SECTIONS)(cargo),
    ...entriesIn("workspace.dependencies")(fieldOf("dependencies")(cargo["workspace"])),
    ...singleEntry("rust-version", fieldOf("rust-version")(cargo["package"])),
  ];
};

/** Lists the Rust toolchain channel a toolchain file pins. */
export const toolchainEntries = (text: string): readonly VersionEntry[] =>
  singleEntry("channel", fieldOf("channel")(parseToml(text)["toolchain"]));
