import { Array as Arr, Option, Record as Rec, Schema, String as Str, pipe } from "effect";
import { getStaticTOMLValue, parseTOML } from "toml-eslint-parser";
import { parse } from "yaml";

import { fieldsOf, namedCatalogsOf } from "#/package/index.ts";
import type { Fields } from "#/package/index.ts";

/** @hime5 msch.version-entries.version-entry */
export interface VersionEntry {
  readonly key: string;
  readonly name: string;
  readonly spec: string;
  readonly npm: boolean;
}

/** @hime5 msch.version-entries.manifest-sections */
const MANIFEST_SECTIONS = ["dependencies", "devDependencies", "optionalDependencies"];

/** @hime5 msch.version-entries.cargo-sections */
const CARGO_SECTIONS = ["dependencies", "dev-dependencies", "build-dependencies"];

const decodeJson = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Unknown));

const decodeString = Schema.decodeUnknownOption(Schema.String);

const decodeVersioned = Schema.decodeUnknownOption(Schema.Struct({ version: Schema.String }));

const decodeSpec = (value: unknown): Option.Option<string> =>
  Option.orElse(decodeString(value), () =>
    Option.map(decodeVersioned(value), ({ version }) => version),
  );

/** @hime5 msch.version-entries.package-manager */
const PackageManager = Schema.String.check(Schema.isPattern(/^[^@]+@[^+]+/u));

const decodePackageManager = Schema.decodeUnknownOption(PackageManager);

const fieldOf =
  (name: string) =>
  (value: unknown): unknown =>
    fieldsOf(value)[name];

const entriesIn =
  (section: string, npm: boolean) =>
  (held: unknown): readonly VersionEntry[] =>
    pipe(
      Rec.toEntries(fieldsOf(held)),
      Arr.flatMap(([name, value]) =>
        pipe(
          decodeSpec(value),
          Option.map((spec) => ({ key: `${section}:${name}`, name, spec, npm })),
          Option.toArray,
        ),
      ),
    );

const sectionsIn =
  (sections: readonly string[], npm: boolean) =>
  (fields: Fields): readonly VersionEntry[] =>
    pipe(
      sections,
      Arr.flatMap((section) => entriesIn(section, npm)(fields[section])),
    );

const packageManagerOf = (value: unknown): readonly VersionEntry[] =>
  pipe(
    decodePackageManager(value),
    Option.map((raw) => {
      const [name, version = ""] = Str.split(raw, "@");
      return { key: `packageManager:${name}`, name, spec: version, npm: true };
    }),
    Option.toArray,
  );

export const manifestEntries = (text: string): readonly VersionEntry[] => {
  const manifest = decodeJson(text).pipe(Option.getOrUndefined, fieldsOf);
  return [
    ...sectionsIn(MANIFEST_SECTIONS, true)(manifest),
    ...sectionsIn(["engines"], false)(manifest),
    ...packageManagerOf(manifest["packageManager"]),
  ];
};

const catalogsIn = (settings: Fields): readonly VersionEntry[] =>
  pipe(
    namedCatalogsOf(settings),
    Arr.flatMap(([name, catalog]) => entriesIn(`catalogs.${name}`, true)(catalog)),
  );

export const workspaceEntries = (text: string): readonly VersionEntry[] => {
  const settings = Option.liftThrowable(() => parse(text) as unknown)().pipe(
    Option.getOrUndefined,
    fieldsOf,
  );
  return [...sectionsIn(["catalog", "overrides"], true)(settings), ...catalogsIn(settings)];
};

const parseToml = (text: string): Fields =>
  pipe(
    Option.liftThrowable(() => getStaticTOMLValue(parseTOML(text)))(),
    Option.map(fieldsOf),
    Option.getOrElse(() => ({})),
  );

const singleEntry = (key: string, value: unknown): readonly VersionEntry[] =>
  pipe(
    decodeSpec(value),
    Option.map((spec) => ({ key, name: key, spec, npm: false })),
    Option.toArray,
  );

export const cargoEntries = (text: string): readonly VersionEntry[] => {
  const cargo = parseToml(text);
  return [
    ...sectionsIn(CARGO_SECTIONS, false)(cargo),
    ...entriesIn("workspace.dependencies", false)(fieldOf("dependencies")(cargo["workspace"])),
    ...singleEntry("rust-version", fieldOf("rust-version")(cargo["package"])),
  ];
};

export const toolchainEntries = (text: string): readonly VersionEntry[] =>
  singleEntry("channel", fieldOf("channel")(parseToml(text)["toolchain"]));
