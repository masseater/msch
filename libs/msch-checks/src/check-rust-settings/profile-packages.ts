import { Array as Arr, Option, Order, Record as Rec, Schema, String as Str, pipe } from "effect";

import { manifestTable, tableAt } from "./manifest-tables.ts";
import type { Table } from "./manifest-tables.ts";

/** @hime5 msch.profile-packages.locked-packages */
const LockedPackages = Schema.Struct({
  package: Schema.Array(Schema.Struct({ name: Schema.String, version: Schema.String })),
});

type LockedPackage = (typeof LockedPackages.Type)["package"][number];

const decodeLockfile = Schema.decodeUnknownOption(LockedPackages);

/** @hime5 msch.profile-packages.every-package */
const EVERY_PACKAGE = "*";

/** @hime5 msch.profile-packages.version-marks */
const VERSION_MARKS: readonly string[] = ["@", ":"];

/** @hime5 msch.profile-packages.start */
const START = 0;

/** @hime5 msch.profile-packages.step */
const STEP = 1;

/** @hime5 msch.profile-packages.halves */
interface Halves {
  readonly before: string;
  readonly after: string;
}

const byLast =
  (separator: string) =>
  (text: string): Option.Option<Halves> =>
    pipe(
      Str.lastIndexOf(separator)(text),
      Option.map((at) => ({
        before: Str.slice(START, at)(text),
        after: Str.slice(at + STEP)(text),
      })),
    );

const isVersion = (text: string): boolean =>
  Option.exists(Str.charAt(START)(text), (first) => first >= "0" && first <= "9");

/** @hime5 msch.profile-packages.package-spec */
interface PackageSpec {
  readonly name: string;
  readonly version: Option.Option<string>;
}

const nameSpecOf = (text: string): PackageSpec =>
  pipe(
    VERSION_MARKS,
    Arr.map((mark) => byLast(mark)(text)),
    Arr.getSomes,
    Arr.head,
    Option.match({
      onNone: () => ({ name: text, version: Option.none() }),
      onSome: ({ before, after }) => ({ name: before, version: Option.some(after) }),
    }),
  );

const lastSegment = (url: string): string =>
  pipe(byLast("/")(url), Option.match({ onNone: () => url, onSome: ({ after }) => after }));

const specOf = (text: string): PackageSpec => {
  if (!Str.includes("/")(text)) {
    return nameSpecOf(text);
  }
  return pipe(
    byLast("#")(text),
    Option.match({
      onNone: () => ({ name: lastSegment(text), version: Option.none() }),
      onSome: ({ before, after }) => {
        if (isVersion(after)) {
          return { name: lastSegment(before), version: Option.some(after) };
        }
        return nameSpecOf(after);
      },
    }),
  );
};

const names =
  ({ name, version }: PackageSpec) =>
  (locked: LockedPackage): boolean =>
    locked.name === name &&
    pipe(
      version,
      Option.match({
        onNone: () => true,
        onSome: (written) =>
          locked.version === written || Str.startsWith(`${written}.`)(locked.version),
      }),
    );

/** @internal */
export const unlockedProfilePackages = (manifest: Table, lockfile: string): readonly string[] => {
  const locked = decodeLockfile(manifestTable(lockfile));
  if (Option.isNone(locked)) {
    return [];
  }
  const profiles = tableAt(manifest, ["profile"]);
  return pipe(
    Arr.sort(Rec.keys(profiles), Order.String),
    Arr.flatMap((profile) =>
      pipe(
        Rec.keys(tableAt(profiles, [profile, "package"])),
        Arr.filter((spec) => {
          const isNamed = names(specOf(spec));
          return spec !== EVERY_PACKAGE && !pipe(locked.value.package, Arr.some(isNamed));
        }),
        Arr.map((spec) => `[profile.${profile}.package.${spec}]`),
      ),
    ),
  );
};
