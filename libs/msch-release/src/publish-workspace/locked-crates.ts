import { reachable } from "@r_masseater/msch-workspace/reachable";
import {
  Array as Arr,
  Effect,
  Option,
  Predicate,
  Record as Rec,
  Schema,
  String as Str,
  pipe,
} from "effect";
import { getStaticTOMLValue, parseTOML } from "toml-eslint-parser";

import { commitsOn } from "./change-log.ts";
import { CRATE_LOCK } from "./crate-versions.ts";
import { textAt } from "./old-files.ts";

type Edges = Parameters<typeof reachable>[0];

/** @hime5 msch.locked-crates.separator */
const SEPARATOR = " ";

/** @hime5 msch.locked-crates.name-and-version */
const NAME_AND_VERSION = 2;

/** @hime5 msch.locked-crates.read-concurrency */
const READ_CONCURRENCY = 4;

/** @hime5 msch.locked-crates.locked-crate */
const CrateSchema = Schema.Struct({
  name: Schema.String,
  version: Schema.String,
  source: Schema.String.pipe(Schema.optionalKey),
  checksum: Schema.String.pipe(Schema.optionalKey),
  dependencies: Schema.String.pipe(Schema.Array, Schema.optionalKey),
});

type LockedCrate = typeof CrateSchema.Type;

/** @hime5 msch.locked-crates.lock */
const LockSchema = Schema.Struct({ package: Schema.Array(CrateSchema) });

const decodeLock = Schema.decodeUnknownOption(LockSchema);

/** @hime5 msch.locked-crates.reached */
interface Reached {
  readonly entries: readonly string[];
  readonly local: readonly string[];
}

const spaced = (parts: readonly string[]): string => Arr.join(parts, SEPARATOR);

const idOf = ({ name, version, source = "", checksum = "" }: LockedCrate): string =>
  spaced([name, version, source, checksum]);

const isLocal = ({ source }: LockedCrate): boolean => Predicate.isUndefined(source);

const namesOf = (crate: LockedCrate): readonly (readonly [string, string])[] => {
  const id = idOf(crate);
  return [
    [crate.name, id],
    [spaced([crate.name, crate.version]), id],
  ];
};

const nameIn = (dependency: string): string => {
  const parts = Str.split(dependency, SEPARATOR);
  return spaced(Arr.take(parts, NAME_AND_VERSION));
};

const edgesOf = (crates: readonly LockedCrate[]): Edges => {
  const named = pipe(
    crates,
    Arr.flatMap(namesOf),
    Arr.groupBy(([name]) => name),
  );
  const idsOf = (dependency: string): readonly string[] =>
    pipe(
      Rec.get(named, nameIn(dependency)),
      Option.toArray,
      Arr.flatten,
      Arr.map(([, id]) => id),
    );
  return pipe(
    crates,
    Arr.map((crate): readonly [string, readonly string[]] => [
      idOf(crate),
      pipe(crate.dependencies ?? [], Arr.flatMap(idsOf)),
    ]),
    Rec.fromEntries,
  );
};

const reachedAmong = (crates: readonly LockedCrate[], roots: readonly string[]): Reached => {
  const edges = edgesOf(crates);
  const own = pipe(
    crates,
    Arr.filter((crate) => isLocal(crate) && Arr.contains(roots, crate.name)),
    Arr.map(idOf),
  );
  const reached = new Set(reachable(edges, own));
  const found = pipe(
    crates,
    Arr.filter((crate) => reached.has(idOf(crate))),
  );
  return {
    entries: pipe(
      found,
      Arr.map(idOf),
      Arr.map((id) => spaced([id, ...(edges[id] ?? [])])),
    ),
    local: pipe(
      found,
      Arr.filter(isLocal),
      Arr.map(({ name }) => name),
    ),
  };
};

/** @internal */
export const reachedIn = (text: string, roots: readonly string[]): Reached =>
  pipe(
    Option.liftThrowable(() => getStaticTOMLValue(parseTOML(text)))(),
    Option.flatMap(decodeLock),
    Option.match({
      onNone: () => ({ entries: [text], local: [] }),
      onSome: (lock) => reachedAmong(lock.package, roots),
    }),
  );

const entriesAt = Effect.fn(function* entriesAt(revision: string, roots: readonly string[]) {
  const lock = yield* textAt(revision, CRATE_LOCK);
  return pipe(
    Option.toArray(lock),
    Arr.flatMap((text) => reachedIn(text, roots).entries),
    Arr.join("\n"),
  );
});

/** @internal */
export const lockMessages = Effect.fn(function* lockMessages(
  roots: readonly string[],
  since: string,
  head: string,
) {
  const commits = yield* commitsOn(CRATE_LOCK, since, head);
  const moved = yield* Effect.filter(
    commits,
    Effect.fn(function* isMoved({ commit }) {
      const before = yield* entriesAt(`${commit}^`, roots);
      const after = yield* entriesAt(commit, roots);
      return before !== after;
    }),
    { concurrency: READ_CONCURRENCY },
  );
  return pipe(
    moved,
    Arr.map(({ message }) => message),
  );
});
