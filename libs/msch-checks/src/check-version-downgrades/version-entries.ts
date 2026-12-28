import { DEPENDENCY_SECTION, PACKAGE_JSON_FILE, PNPM_WORKSPACE_FILE } from "@r_masseater/glossary";
import {
  CARGO_DEPENDENCY_TABLES,
  CARGO_TOML_FILE,
  DEVIATION_SECTION,
  RUST_TOOLCHAIN_FILE,
} from "@r_masseater/msch-vocabulary";
import { fieldsOf, namedCatalogsOf } from "@r_masseater/msch-workspace/package";
import { readStaticToml } from "@r_masseater/msch-workspace/toml-entries";
import { baseName } from "@r_masseater/quinvaro";
import {
  Array as Arr,
  Option,
  Predicate,
  Record as Rec,
  Schema,
  String as Str,
  pipe,
} from "effect";
import { parse as parseSemver } from "semver";
import { parse } from "yaml";

type Fields = ReturnType<typeof fieldsOf>;

/** @hime5 msch.version-entries.version-entry */
export interface VersionEntry {
  readonly key: string;
  readonly name: string;
  readonly spec: string;
  readonly npm: boolean;
}

const MANIFEST_SECTIONS = [
  DEPENDENCY_SECTION.dependencies,
  DEPENDENCY_SECTION.devDependencies,
  DEPENDENCY_SECTION.optionalDependencies,
];

const decodeJson = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Unknown));

const decodeString = Schema.decodeUnknownOption(Schema.String);

const decodeVersioned = Schema.decodeUnknownOption(Schema.Struct({ version: Schema.String }));

const decodeSpec = (value: unknown): Option.Option<string> =>
  Option.orElse(decodeString(value), () =>
    Option.map(decodeVersioned(value), ({ version }) => version),
  );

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

/** @hime5 msch.version-entries.start */
const START = 0;

/** @hime5 msch.version-entries.package-manager-separator */
const AT = "@";

const packageManagerEntry = (value: string): Option.Option<VersionEntry> =>
  pipe(
    Str.indexOf(AT)(value),
    Option.filter((at) => at > START),
    Option.flatMap((at) => {
      const name = Str.slice(START, at)(value);
      const parsed = parseSemver(Str.slice(at + AT.length)(value));
      return pipe(
        Option.fromNullishOr(parsed),
        Option.map(({ version }): VersionEntry => ({
          key: `packageManager:${name}`,
          name,
          spec: version,
          npm: true,
        })),
      );
    }),
  );

const packageManagerOf = (value: unknown): readonly VersionEntry[] =>
  pipe(
    Option.liftPredicate(value, Predicate.isString),
    Option.flatMap(packageManagerEntry),
    Option.toArray,
  );

const devEngineEntry = (prefix: string, raw: unknown): readonly VersionEntry[] => {
  if (Arr.isArray(raw)) {
    return pipe(
      raw,
      Arr.flatMap((item) => devEngineEntry(prefix, item)),
    );
  }
  const { name, version } = fieldsOf(raw);
  if (!Predicate.isString(name) || !Predicate.isString(version)) {
    return [];
  }
  return [{ key: `${prefix}:${name}`, name, spec: version, npm: true }];
};

const devEnginesOf = (raw: unknown): readonly VersionEntry[] => {
  const fields = fieldsOf(raw);
  return [
    ...devEngineEntry("devEngines.packageManager", fields["packageManager"]),
    ...devEngineEntry("devEngines.runtime", fields["runtime"]),
  ];
};

export const manifestEntries = (text: string): readonly VersionEntry[] => {
  const manifest = decodeJson(text).pipe(Option.getOrUndefined, fieldsOf);
  return [
    ...sectionsIn(MANIFEST_SECTIONS, true)(manifest),
    ...sectionsIn(["engines"], false)(manifest),
    ...packageManagerOf(manifest["packageManager"]),
    ...devEnginesOf(manifest["devEngines"]),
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
  return [
    ...sectionsIn(["catalog", DEVIATION_SECTION.overrides], true)(settings),
    ...catalogsIn(settings),
  ];
};

const parseToml = (text: string): Fields =>
  pipe(
    readStaticToml(text),
    Option.map(fieldsOf),
    Option.getOrElse(() => ({})),
  );

const singleEntry = (key: string, value: unknown, name = key): readonly VersionEntry[] =>
  pipe(
    decodeSpec(value),
    Option.map((spec) => ({ key, name, spec, npm: false })),
    Option.toArray,
  );

const targetSectionsIn = (target: unknown): readonly VersionEntry[] =>
  pipe(
    Rec.toEntries(fieldsOf(target)),
    Arr.flatMap(([name, body]) =>
      pipe(
        CARGO_DEPENDENCY_TABLES,
        Arr.flatMap((section) =>
          entriesIn(`target.${name}.${section}`, false)(fieldOf(section)(body)),
        ),
      ),
    ),
  );

export const cargoEntries = (text: string): readonly VersionEntry[] => {
  const cargo = parseToml(text);
  const { workspace } = cargo;
  return [
    ...sectionsIn(CARGO_DEPENDENCY_TABLES, false)(cargo),
    ...targetSectionsIn(cargo["target"]),
    ...entriesIn("workspace.dependencies", false)(fieldOf("dependencies")(workspace)),
    ...singleEntry("rust-version", fieldOf("rust-version")(cargo["package"])),
    ...singleEntry(
      "workspace.package.rust-version",
      fieldOf("rust-version")(fieldOf("package")(workspace)),
      "rust-version",
    ),
  ];
};

export const toolchainEntries = (text: string): readonly VersionEntry[] =>
  singleEntry("channel", fieldOf("channel")(parseToml(text)["toolchain"]));

/** @hime5 msch.version-downgrade.reader */
type VersionReader = (text: string) => readonly VersionEntry[];

/** @hime5 msch.version-downgrade.readers */
const READERS: readonly (readonly [(name: string) => boolean, VersionReader])[] = [
  [(name): boolean => baseName(name) === PACKAGE_JSON_FILE, manifestEntries],
  [(name): boolean => name === PNPM_WORKSPACE_FILE, workspaceEntries],
  [(name): boolean => baseName(name) === CARGO_TOML_FILE, cargoEntries],
  [(name): boolean => baseName(name) === RUST_TOOLCHAIN_FILE, toolchainEntries],
];

export const versionReaderOf = (name: string): Option.Option<VersionReader> =>
  pipe(
    READERS,
    Arr.findFirst(([matches]) => matches(name)),
    Option.map(([, read]) => read),
  );
