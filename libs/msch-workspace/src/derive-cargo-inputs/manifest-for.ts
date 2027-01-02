import { Array as Arr, Option, pipe, Record as Rec, Schema, String as Str } from "effect";

/** @hime5 msch.manifest-for.workspace */
const WORKSPACE = "workspace";

/** @hime5 msch.manifest-for.profile */
const PROFILE = "profile";

/** @hime5 msch.manifest-for.package */
const PACKAGE = "package";

/** @hime5 msch.manifest-for.member-lists */
const MEMBER_LISTS = new Set(["members", "exclude", "default-members"]);

/** @hime5 msch.manifest-for.every-package */
const EVERY_PACKAGE = "*";

/** @hime5 msch.manifest-for.version-mark */
const VERSION_MARK = "@";

/** @hime5 msch.manifest-for.url-mark */
const URL_MARK = "/";

/** @hime5 msch.manifest-for.table */
type Table = Readonly<Record<string, unknown>>;

/** @hime5 msch.manifest-for.manifest-json */
const ManifestJson = Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown));

const decodeManifest = Schema.decodeUnknownOption(ManifestJson);

const encodeManifest = Schema.encodeOption(ManifestJson);

const decodeTable = Schema.decodeUnknownOption(Schema.Record(Schema.String, Schema.Unknown));

const mapTable =
  (change: (table: Table) => Table) =>
  (value: unknown): unknown =>
    pipe(
      decodeTable(value),
      Option.map(change),
      Option.getOrElse(() => value),
    );

const mapField =
  (name: string, change: (value: unknown) => unknown) =>
  (table: Table): Table => {
    if (!Rec.has(table, name)) {
      return table;
    }
    return { ...table, [name]: change(table[name]) };
  };

const nameOf = (spec: string): string => Arr.headNonEmpty(Str.split(spec, VERSION_MARK));

const overrides =
  (closure: readonly string[]) =>
  (spec: string): boolean =>
    spec === EVERY_PACKAGE ||
    Str.includes(URL_MARK)(spec) ||
    pipe(closure, Arr.contains(nameOf(spec)));

const withoutMembers = (workspace: Table): Table =>
  pipe(
    workspace,
    Rec.filter((_value, key) => !MEMBER_LISTS.has(key)),
  );

const keptOverrides = (closure: readonly string[]): ((packages: unknown) => unknown) => {
  const applies = overrides(closure);
  return mapTable((packages) =>
    pipe(
      packages,
      Rec.filter((_value, spec) => applies(spec)),
    ),
  );
};

const profilesFor = (closure: readonly string[]): ((profiles: unknown) => unknown) => {
  const profileFor = mapTable(mapField(PACKAGE, keptOverrides(closure)));
  return mapTable(Rec.map(profileFor));
};

const withoutMemberLists = mapField(WORKSPACE, mapTable(withoutMembers));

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
