import { CARGO_LOCK_FILE, CARGO_TOML_FILE } from "@r_masseater/msch-vocabulary";
import { workspaceDirectories, writeLockedClosures } from "@r_masseater/msch-workspace/workspace";
import { withinAny } from "@r_masseater/quinvaro";
import { workspaceClosure } from "@r_masseater/repo-kit/project";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Order, Record as Rec, String as Str, pipe } from "effect";
import { extname } from "pathe";

import { listingOf } from "./listing.ts";
import type { Listed } from "./listing.ts";
import { outsideReads, reachAmong } from "./outside-reads.ts";
import type { Reach } from "./outside-reads.ts";
import { ROOT_UNIT, ownerAmong, unitsWith } from "./units.ts";
import type { Keys, Unit } from "./units.ts";

/** @hime5 msch.snapshot.path-separator */
const SEPARATOR = "/";

/** @hime5 msch.snapshot.field-separator */
const FIELD_SEPARATOR = "\0";

/** @hime5 msch.snapshot.line-separator */
const LINE_SEPARATOR = "\n";

/** @hime5 msch.snapshot.start */
const START = 0;

/** @hime5 msch.snapshot.read-concurrency */
const READ_CONCURRENCY = 16;

/** @hime5 msch.snapshot.config-extensions */
const CONFIG_EXTENSIONS = new Set([".ts", ".mts", ".cts", ".js", ".mjs", ".cjs"]);

/** @hime5 msch.snapshot.shared-files */
const SHARED_FILES: ReadonlySet<string> = new Set([
  ".cargo/config.toml",
  ".gitignore",
  CARGO_LOCK_FILE,
  CARGO_TOML_FILE,
  "rust-toolchain.toml",
  "tsconfig.json",
]);

/** @hime5 msch.snapshot.no-listing */
const NO_LISTING = "git does not list the files here";

/** @hime5 msch.snapshot.no-installation */
const NO_INSTALLATION = "no finished installation of the dependencies is here";

/** @hime5 msch.run-changed.work-tree-snapshot */
export interface Snapshot {
  readonly units: readonly Unit[];
  readonly stamps: Keys;
  readonly installed: readonly string[];
}

/** @hime5 msch.snapshot.member */
interface Member {
  readonly name: string;
  readonly closure: readonly string[];
  readonly reach: Reach;
  readonly installed: Option.Option<string>;
}

/** @hime5 msch.snapshot.printed-member */
interface PrintedMember extends Member {
  readonly line: string;
}

/** @hime5 msch.snapshot.present */
interface Present {
  readonly file: string;
  readonly mark: string;
  readonly stamp: string;
}

/** @hime5 msch.snapshot.found */
interface Found {
  readonly root: string;
  readonly names: readonly string[];
  readonly present: readonly Present[];
  readonly installations: Keys;
}

/** @hime5 msch.snapshot.layout */
interface Layout {
  readonly root: string;
  readonly runtime: string;
  readonly names: readonly string[];
  readonly present: readonly Present[];
  readonly base: Member;
  readonly members: readonly Member[];
}

/** @hime5 msch.snapshot.entry */
type Entry = readonly [file: string, print: string];

/** @hime5 msch.snapshot.owned */
type Owned = Readonly<Record<string, readonly Entry[]>>;

/** @hime5 msch.snapshot.print */
type Print = (present: Present, root: string) => Effect.Effect<string, never, RepositoryFiles>;

const isNamedConfigScript = (file: string): boolean => {
  const extension = extname(file);
  if (!CONFIG_EXTENSIONS.has(extension)) {
    return false;
  }
  const stem = Str.slice(START, file.length - extension.length)(file);
  return Str.endsWith(".config")(stem) && stem.length > ".config".length;
};

const isSharedConfig = (file: string): boolean => {
  if (SHARED_FILES.has(file)) {
    return true;
  }
  if (Str.includes(SEPARATOR)(file)) {
    return false;
  }
  if (Str.startsWith("tsconfig.")(file) && Str.endsWith(".json")(file)) {
    return true;
  }
  return isNamedConfigScript(file);
};

const digestOf: Print = ({ file, mark }, root) =>
  Effect.gen(function* readDigest() {
    const files = yield* RepositoryFiles;
    const digest = yield* files.hashFile(files.join(root, file));
    return Arr.join([mark, ...Option.toArray(digest)], FIELD_SEPARATOR);
  });

const stampOf: Print = ({ stamp }) => Effect.succeed(stamp);

const presentIn = Effect.fn(function* presentIn(root: string, [file, listed]: Listed) {
  const files = yield* RepositoryFiles;
  const path = files.join(root, file);
  const target = yield* files.readLink(path);
  const stat = yield* files.stamp(path);
  const mark = Arr.join([listed, ...Option.toArray(target)], FIELD_SEPARATOR);
  const times = pipe(
    Option.toArray(stat),
    Arr.flatMap(({ modified, size, inode }) => [String(modified), String(size), inode]),
  );
  const stamp = Arr.join([mark, ...times], FIELD_SEPARATOR);
  return Option.liftPredicate(
    { file, mark, stamp } satisfies Present,
    () => Option.isSome(target) || Option.isSome(stat),
  );
});

const entryOf = ([file, print]: Entry): string => `${file}${FIELD_SEPARATOR}${print}`;

const hashed = (lines: readonly string[]): Effect.Effect<string, never, RepositoryFiles> =>
  Effect.gen(function* hashLines() {
    const files = yield* RepositoryFiles;
    return yield* files.hash(Arr.join(lines, LINE_SEPARATOR));
  });

const entriesIn = (owned: Owned, name: string): readonly Entry[] =>
  Option.getOrElse(Rec.get(owned, name), (): readonly Entry[] => []);

const linesIn = (owned: Owned, name: string): readonly string[] =>
  pipe(entriesIn(owned, name), Arr.map(entryOf));

const closureOf = Effect.fn(function* closureOf(root: string, name: string) {
  const files = yield* RepositoryFiles;
  const directories = yield* workspaceClosure(files.join(root, name));
  const names = pipe(
    directories,
    Arr.map((directory) => files.relative(root, directory)),
    Arr.map((relative) =>
      Option.getOrElse(Option.liftPredicate(relative, Str.isNonEmpty), () => ROOT_UNIT),
    ),
  );
  return Arr.sort(names, Order.String);
});

const membersIn = Effect.fn(function* membersIn({ root, names, present, installations }: Found) {
  const pairs = yield* Effect.forEach(
    Arr.prepend(names, ROOT_UNIT),
    (name) => closureOf(root, name).pipe(Effect.map((closure) => [name, closure] as const)),
    { concurrency: READ_CONCURRENCY },
  );
  const reads = yield* outsideReads(root, names, present);
  const reachOf = reachAmong(Rec.fromEntries(pairs), reads);
  return pipe(
    pairs,
    Arr.map(([name, closure]): Member => ({
      name,
      closure,
      reach: reachOf(name),
      installed: Rec.get(installations, name),
    })),
  );
});

const orReason =
  (reason: string) =>
  <Value>(value: Option.Option<Value>): Effect.Effect<Value, string> =>
    Effect.fromOption(value).pipe(Effect.mapError(() => reason));

const layoutOf = Effect.fn(function* layoutOf(root: string, runtime: string) {
  const listing = yield* listingOf(root).pipe(Effect.flatMap(orReason(NO_LISTING)));
  const installations = yield* writeLockedClosures(root).pipe(
    Effect.flatMap(orReason(NO_INSTALLATION)),
  );
  const found = yield* Effect.forEach(listing, (listed) => presentIn(root, listed), {
    concurrency: READ_CONCURRENCY,
  });
  const present = Arr.getSomes(found);
  const names = yield* workspaceDirectories(root);
  const [base, ...members] = yield* membersIn({ root, names, present, installations });
  return { root, runtime, names, present, base, members } satisfies Layout;
});

const installedAmong = ({ base, members }: Layout): readonly string[] => {
  const all = [base, ...members];
  const missing = pipe(
    all,
    Arr.filter(({ installed }) => Option.isNone(installed)),
    Arr.map(({ name }) => name),
  );
  const isWhole = ({ reach }: Member): boolean =>
    !Arr.isReadonlyArrayNonEmpty(Arr.intersection(reach.units, missing));
  if (!isWhole(base)) {
    return [];
  }
  return pipe(
    all,
    Arr.filter(isWhole),
    Arr.map(({ name }) => name),
  );
};

const linesAmong = (
  members: readonly PrintedMember[],
  closure: readonly string[],
): readonly string[] =>
  pipe(
    members,
    Arr.filter(({ name }) => Arr.contains(closure, name)),
    Arr.map(({ line }) => line),
  );

const linesUnder = (entries: readonly Entry[], paths: readonly string[]): readonly string[] =>
  pipe(
    entries,
    Arr.filter(([file]) => withinAny(paths)(file)),
    Arr.map(entryOf),
  );

const printedIn =
  (owned: Owned) =>
  (member: Member): Effect.Effect<PrintedMember, never, RepositoryFiles> =>
    hashed(linesIn(owned, member.name)).pipe(
      Effect.map((print) => [member.name, print, ...Option.toArray(member.installed)]),
      Effect.map((fields) => ({ ...member, line: Arr.join(fields, FIELD_SEPARATOR) })),
    );

const ownedEntries = Effect.fn(function* ownedEntries(layout: Layout, print: Print) {
  const entries = yield* Effect.forEach(
    layout.present,
    (present) =>
      print(present, layout.root).pipe(Effect.map((printed): Entry => [present.file, printed])),
    { concurrency: READ_CONCURRENCY },
  );
  const ownerOf = ownerAmong(layout.names);
  return Arr.groupBy(entries, ([file]) => ownerOf(file));
});

const sharedKey = (
  { runtime, base }: Layout,
  owned: Owned,
  members: readonly PrintedMember[],
): Effect.Effect<string, never, RepositoryFiles> => {
  const config = pipe(
    entriesIn(owned, ROOT_UNIT),
    Arr.filter(([file]) => isSharedConfig(file)),
    Arr.map(entryOf),
  );
  return hashed([
    runtime,
    ...Option.toArray(base.installed),
    ...config,
    ...linesAmong(members, base.closure),
  ]);
};

const keysIn = Effect.fn(function* keysIn(layout: Layout, print: Print) {
  const owned = yield* ownedEntries(layout, print);
  const base = yield* printedIn(owned)(layout.base);
  const members = yield* Effect.forEach(layout.members, printedIn(owned), { concurrency: 1 });
  const shared = yield* sharedKey(layout, owned, members);
  const all = [base, ...members];
  const outside = entriesIn(owned, ROOT_UNIT);
  const keys = yield* Effect.forEach(
    all,
    ({ name, reach }) =>
      hashed([
        shared,
        name,
        ...linesAmong(all, reach.units),
        ...linesUnder(outside, reach.paths),
      ]).pipe(Effect.map((key) => [name, key] as const)),
    { concurrency: 1 },
  );
  return Rec.fromEntries(keys) satisfies Keys;
});

export const stampsOf = (
  root: string,
  runtime: string,
): Effect.Effect<Keys, never, Effect.Services<ReturnType<typeof layoutOf>>> =>
  layoutOf(root, runtime).pipe(
    Effect.flatMap((layout) => keysIn(layout, stampOf)),
    Effect.orElseSucceed((): Keys => ({})),
  );

export const snapshotOf = Effect.fn(function* snapshotOf(root: string, runtime: string) {
  const layout = yield* layoutOf(root, runtime);
  const stamps = yield* keysIn(layout, stampOf);
  const keys = yield* keysIn(layout, digestOf);
  const listed = pipe(
    layout.present,
    Arr.map(({ file }) => file),
  );
  return {
    units: unitsWith({ names: layout.names, listed }, keys),
    stamps,
    installed: installedAmong(layout),
  } satisfies Snapshot;
});
