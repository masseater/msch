import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Order, Record as Rec, String as Str, pipe } from "effect";

import { baseName } from "#/shared/lib/base-revision.ts";

/** @hime5 msch.migration-order.rule Rule name under which a new migration that sorts before an applied one is reported. */
const RULE: RuleName = "migration-order";

/** @hime5 msch.migration-order.snapshot File each Drizzle migration folder holds with the schema after it. */
const SNAPSHOT = "snapshot.json";

/** @hime5 msch.migration-order.migration SQL file each Drizzle migration folder holds. */
const MIGRATION = "migration.sql";

/** @hime5 msch.migration-order.snapshots Glob that finds the snapshot of every migration folder. */
const SNAPSHOTS: readonly string[] = [`*/${SNAPSHOT}`];

/** @hime5 msch.migration-order.first Line and column at which an out-of-order migration is reported. */
const FIRST = 1;

/** @hime5 msch.migration-order.read-concurrency How many migrations are read from the tree and the base at once. */
const READ_CONCURRENCY = 16;

interface Migration {
  readonly file: string;
  readonly directory: string;
  readonly folder: string;
  readonly applied: boolean;
}

const isSnapshot =
  (basename: (file: string) => string) =>
  (file: string): boolean =>
    basename(file) === SNAPSHOT;

const migrationAt = Effect.fn("migrationAt")(function* migrationAt(
  root: string,
  base: string,
  file: string,
) {
  const files = yield* RepositoryFiles;
  const folder = files.dirname(file);
  const sql = files.join(folder, MIGRATION);
  const [here, there, sqlHere, sqlThere] = yield* Effect.all(
    [
      files.exists(files.join(root, file)),
      files.readAtRevision(root, base, file),
      files.exists(files.join(root, sql)),
      files.readAtRevision(root, base, sql),
    ],
    { concurrency: "unbounded" },
  );
  const applied = Option.isSome(there) && Option.isSome(sqlThere);
  return pipe(
    Option.some<Migration>({
      file,
      directory: files.dirname(folder),
      folder: files.basename(folder),
      applied,
    }),
    Option.filter(() => (here && sqlHere) || applied),
  );
});

const latestOf = (migrations: readonly Migration[]): Option.Option<Migration> =>
  pipe(
    migrations,
    Arr.filter(({ applied }) => applied),
    Arr.map(({ folder }) => folder),
    Arr.match({
      onEmpty: () => Option.none<string>(),
      onNonEmpty: (folders) => Option.some(Arr.max(folders, Str.Order)),
    }),
    Option.flatMap((folder) =>
      Arr.findFirst(migrations, (migration) => migration.folder === folder),
    ),
  );

const isBefore =
  (later: Migration) =>
  (migration: Migration): boolean =>
    !migration.applied && Order.isLessThan(Str.Order)(migration.folder, later.folder);

const outOfOrder =
  (root: string, base: string, join: (...segments: readonly string[]) => string) =>
  (migrations: readonly Migration[]): readonly Problem[] =>
    pipe(
      latestOf(migrations),
      Option.map((latest) =>
        pipe(
          migrations,
          Arr.filter(isBefore(latest)),
          Arr.map(({ file, folder }): Problem => ({
            file: join(root, file),
            line: FIRST,
            column: FIRST,
            rule: RULE,
            message: `${folder} is new, but it sorts before ${latest.folder}, which ${base} already has. A database that has applied ${latest.folder} rejects an earlier migration, so delete ${folder} and generate it again after ${latest.folder}.`,
          })),
        ),
      ),
      Option.getOrElse((): readonly Problem[] => []),
    );

/** @internal */
export const checkMigrationOrder = Effect.fn("checkMigrationOrder")(function* checkMigrationOrder(
  root: string,
) {
  const files = yield* RepositoryFiles;
  const base = yield* baseName;
  const found = yield* files.mergeBase(root, base);
  if (Option.isNone(found)) {
    return [];
  }
  const [listed, changed] = yield* Effect.all(
    [files.matchingFiles(root, SNAPSHOTS), files.changedFiles(root, base)],
    { concurrency: "unbounded" },
  );
  const snapshots = pipe(
    [...listed, ...changed],
    Arr.filter(isSnapshot(files.basename)),
    Arr.dedupe,
  );
  const migrations = yield* Effect.forEach(snapshots, (file) => migrationAt(root, base, file), {
    concurrency: READ_CONCURRENCY,
  });
  return pipe(
    Arr.getSomes(migrations),
    Arr.groupBy(({ directory }) => directory),
    Rec.values,
    Arr.flatMap(outOfOrder(root, base, files.join)),
  );
});
