import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Record as Rec, Schema, String as Str, pipe } from "effect";
import { getStaticTOMLValue, parseTOML } from "toml-eslint-parser";

import { MANIFEST_FILE } from "./cargo-metadata.ts";

/**
 * Cargo manifest table that holds the workspace members.
 * @hime5 msch.root-manifest.workspace
 */
const WORKSPACE = "workspace";

/**
 * Cargo manifest table of build profiles, whose per-package overrides are trimmed to the closure.
 * @hime5 msch.root-manifest.profile
 */
const PROFILE = "profile";

/**
 * Key inside a profile that holds per-package overrides.
 * @hime5 msch.root-manifest.package
 */
const PACKAGE = "package";

/**
 * Workspace keys that list member crates, removed so the derived manifest does not depend on which
 * crates exist.
 * @hime5 msch.root-manifest.member-lists
 */
const MEMBER_LISTS = new Set(["members", "exclude", "default-members"]);

/**
 * Profile override spec that applies to all packages and is always kept.
 * @hime5 msch.root-manifest.every-package
 */
const EVERY_PACKAGE = "*";

/**
 * Separates a crate name from its version in a profile override spec.
 * @hime5 msch.root-manifest.version-mark
 */
const VERSION_MARK = "@";

/**
 * Character that marks a profile override spec naming a source URL, kept since it cannot be matched
 * by name.
 * @hime5 msch.root-manifest.url-mark
 */
const URL_MARK = "/";

/** A TOML table read as a plain record. */
type Table = Readonly<Record<string, unknown>>;

/** Base for the error classes of this module. */
const taggedError = Schema.TaggedError;

class ManifestUnreadable extends taggedError<
  ManifestUnreadable,
  { readonly brand: unique symbol }
>()("ManifestUnreadable", { file: Schema.String }) {}

/** The Cargo manifest carried as a JSON string of a record. */
const ManifestJson = Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown));

/** Parses a manifest JSON string, or nothing when it is not a record. */
const decodeManifest = Schema.decodeUnknownOption(ManifestJson);

/** Writes a manifest record back to a JSON string. */
const encodeManifest = Schema.encodeOption(ManifestJson);

/** Writes any parsed TOML value as a JSON string. */
const encodeJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

/** Reads a value as a record, or nothing when it is not a table. */
const decodeTable = Schema.decodeUnknownOption(Schema.Record(Schema.String, Schema.Unknown));

/** Applies a change to a value when it is a table and leaves anything else as it was. */
const mapTable =
  (change: (table: Table) => Table) =>
  (value: unknown): unknown =>
    pipe(
      decodeTable(value),
      Option.map(change),
      Option.getOrElse(() => value),
    );

/** Applies a change to one field of a table when the field is present. */
const mapField =
  (name: string, change: (value: unknown) => unknown) =>
  (table: Table): Table => {
    if (!Rec.has(table, name)) {
      return table;
    }
    return { ...table, [name]: change(table[name]) };
  };

/** Crate name of a profile override spec, without its version. */
const nameOf = (spec: string): string => Arr.headNonEmpty(Str.split(spec, VERSION_MARK));

/**
 * Tells whether a profile override spec should stay because it targets all packages, a URL source
 * or a crate in the closure.
 */
const overrides =
  (closure: readonly string[]) =>
  (spec: string): boolean =>
    spec === EVERY_PACKAGE ||
    Str.includes(URL_MARK)(spec) ||
    pipe(closure, Arr.contains(nameOf(spec)));

/** Removes the member lists from the workspace table. */
const withoutMembers = (workspace: Table): Table =>
  pipe(
    workspace,
    Rec.filter((_value, key) => !MEMBER_LISTS.has(key)),
  );

/** Keeps only the per-package profile overrides that concern the closure. */
const keptOverrides = (closure: readonly string[]): ((packages: unknown) => unknown) => {
  const applies = overrides(closure);
  return mapTable((packages) =>
    pipe(
      packages,
      Rec.filter((_value, spec) => applies(spec)),
    ),
  );
};

/** Trims the package overrides of every profile to the closure. */
const profilesFor = (closure: readonly string[]): ((profiles: unknown) => unknown) => {
  const profileFor = mapTable(mapField(PACKAGE, keptOverrides(closure)));
  return mapTable(Rec.map(profileFor));
};

/** Removes the member lists from a manifest's workspace table. */
const withoutMemberLists = mapField(WORKSPACE, mapTable(withoutMembers));

/**
 * Reads the root Cargo.toml of a repository and returns it as a JSON string, failing when the TOML
 * cannot be parsed.
 */
export const readManifest = Effect.fn("readManifest")(function* readManifest(root: string) {
  const files = yield* RepositoryFiles;
  const file = files.join(root, MANIFEST_FILE);
  const text = yield* files.readFile(file);
  const value = yield* Effect.try({
    try: () =>
      text.pipe(
        Option.getOrElse(() => ""),
        parseTOML,
        getStaticTOMLValue,
      ),
    catch: () => ManifestUnreadable.make({ file }),
  });
  return yield* encodeJson(value);
});

/**
 * Derives the part of the root manifest a set of crates depends on, so a cache key changes only
 * when that part does.
 */
export const manifestFor =
  (closure: readonly string[]) =>
  (manifest: string): string => {
    const forClosure = mapField(PROFILE, profilesFor(closure));
    return pipe(
      decodeManifest(manifest),
      Option.map(withoutMemberLists),
      Option.map(forClosure),
      Option.flatMap(encodeManifest),
      Option.getOrElse(() => manifest),
    );
  };
