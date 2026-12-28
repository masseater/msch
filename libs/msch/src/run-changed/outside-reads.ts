import { startedOnce } from "@r_masseater/msch-workspace/started-once";
import { includesAny, isInside, isTestFile, segments } from "@r_masseater/quinvaro";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Record as Rec, String as Str, pipe } from "effect";

import { locatedPathsIn } from "./located-paths.ts";
import { ROOT_UNIT, isSourceFile, ownerAmong } from "./units.ts";

/** @hime5 msch.outside-reads.read-concurrency */
const READ_CONCURRENCY = 16;

/** @hime5 msch.outside-reads.path-separator */
const SEPARATOR = "/";

/** @hime5 msch.outside-reads.field-separator */
const FIELD_SEPARATOR = "\0";

/** @hime5 msch.outside-reads.above */
const ABOVE = "..";

/** @hime5 msch.outside-reads.quotes */
const QUOTES = ['"', "'"];

/** @hime5 msch.outside-reads.own-place */
const OWN_PLACE = "import.meta";

/** @hime5 msch.outside-reads.climbs */
const CLIMBS = ['"..', "'..", "`..", "/..", "dirname("];

/** @hime5 msch.outside-reads.stamped */
export interface Stamped {
  readonly file: string;
  readonly stamp: string;
}

/** @hime5 msch.outside-reads.reach */
export interface Reach {
  readonly units: readonly string[];
  readonly paths: readonly string[];
}

/** @hime5 msch.outside-reads.reads */
export interface Reads extends Reach {
  readonly unit: string;
  readonly isTest: boolean;
}

/** @hime5 msch.outside-reads.place */
interface Place {
  readonly file: string;
  readonly unit: string;
  readonly isWhole: boolean;
}

/** @hime5 msch.outside-reads.closures */
export type Closures = Readonly<Record<string, readonly string[]>>;

const foundOnce = startedOnce<readonly string[]>();

const canLeave = (text: string, depth: number): boolean => {
  const climb = Str.repeat(depth)(`${ABOVE}${SEPARATOR}`);
  const specifiers = pipe(QUOTES, Arr.map(Str.concat(climb)));
  return (
    includesAny(specifiers)(text) || (Str.includes(OWN_PLACE)(text) && includesAny(CLIMBS)(text))
  );
};

const holds =
  (names: readonly string[]) =>
  (path: string): boolean =>
    pipe(names, Arr.some(isInside(path)));

const pathsIn = Effect.fn(function* pathsIn(root: string, { file, unit, isWhole }: Place) {
  const files = yield* RepositoryFiles;
  const path = files.join(root, file);
  const text = yield* files.readFile(path).pipe(Effect.map(Option.getOrElse(() => "")));
  const { length } = segments(files.relative(unit, file));
  if (!isWhole && !canLeave(text, length)) {
    return [];
  }
  const located = yield* locatedPathsIn(path, text);
  return pipe(
    located,
    Arr.map((found) => files.relative(root, found)),
    Arr.filter((found) => !Str.startsWith(ABOVE)(found)),
  );
});

const knownPathsIn = Effect.fn(function* knownPathsIn(root: string, place: Place, stamp: string) {
  const context = yield* Effect.context<RepositoryFiles>();
  const { file, unit, isWhole } = place;
  const key = Arr.join([root, unit, String(isWhole), file, stamp], FIELD_SEPARATOR);
  return yield* Effect.promise(() =>
    foundOnce(key, () => Effect.runPromiseWith(context)(pathsIn(root, place))),
  );
});

const readsIn = (
  names: readonly string[],
): ((root: string, stamped: Stamped) => Effect.Effect<Reads, never, RepositoryFiles>) => {
  const ownerOf = ownerAmong(names);
  const ownerOfPath = (path: string): string => ownerOf(`${path}${SEPARATOR}`);
  const unitsAt = (path: string): readonly string[] => [
    ...Arr.filter([ownerOfPath(path)], (owner) => owner !== ROOT_UNIT),
    ...pipe(names, Arr.filter(isInside(path))),
  ];
  return Effect.fn(function* readsOfFile(root, { file, stamp }) {
    const unit = ownerOf(file);
    const isTest = isTestFile(file);
    const found = yield* knownPathsIn(root, { file, unit, isWhole: holds(names)(unit) }, stamp);
    const kept = pipe(
      found,
      Arr.filter((path) => isTest || !holds(names)(path)),
    );
    return {
      unit,
      isTest,
      units: pipe(kept, Arr.flatMap(unitsAt)),
      paths: pipe(
        kept,
        Arr.filter((path) => ownerOfPath(path) === ROOT_UNIT),
      ),
    };
  });
};

export const outsideReads = (
  root: string,
  names: readonly string[],
  present: readonly Stamped[],
): Effect.Effect<readonly Reads[], never, RepositoryFiles> => {
  const readsOfFile = readsIn(names);
  return Effect.forEach(
    pipe(
      present,
      Arr.filter(({ file }) => isSourceFile(file)),
    ),
    (stamped) => readsOfFile(root, stamped),
    { concurrency: READ_CONCURRENCY },
  );
};

const readsBy = (
  reads: readonly Reads[],
  isWanted: (read: Reads) => boolean,
): ((unit: string) => readonly Reads[]) => {
  const byUnit = pipe(
    reads,
    Arr.filter((read) => isWanted(read)),
    Arr.groupBy(({ unit }) => unit),
  );
  return (unit) => Option.getOrElse(Rec.get(byUnit, unit), (): readonly Reads[] => []);
};

const unitsRead = Arr.flatMap(({ units }: Reads) => units);

const pathsRead = Arr.flatMap(({ paths }: Reads) => paths);

export const reachAmong = (
  closures: Closures,
  reads: readonly Reads[],
): ((name: string) => Reach) => {
  const testsOf = readsBy(reads, ({ isTest }) => isTest);
  const sourcesOf = readsBy(reads, ({ isTest }) => !isTest);
  const next = (unit: string): readonly string[] => [
    unit,
    ...Option.getOrElse(Rec.get(closures, unit), (): readonly string[] => []),
    ...unitsRead(sourcesOf(unit)),
  ];
  const grown = (units: readonly string[]): readonly string[] => {
    const wider = pipe(units, Arr.flatMap(next), Arr.dedupe);
    if (wider.length === units.length) {
      return wider;
    }
    return grown(wider);
  };
  return (name) => {
    const own = testsOf(name);
    const units = grown(Arr.dedupe([name, ...unitsRead(own)]));
    const read = [...own, ...pipe(units, Arr.flatMap(sourcesOf))];
    return { units, paths: Arr.dedupe(pathsRead(read)) };
  };
};
