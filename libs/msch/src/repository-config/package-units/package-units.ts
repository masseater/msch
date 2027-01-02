import { isChecked } from "@r_masseater/msch-release/publish-workspace";
import { publicDirectories } from "@r_masseater/msch-workspace/package";
import { readManifest } from "@r_masseater/repo-kit/package-dependencies";
import { workspaceClosure } from "@r_masseater/repo-kit/project";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Config, Effect, Option, Record as Rec, pipe } from "effect";

import type { CompatUnits, PackageUnit } from "#/repository-config/unit-tasks/index.ts";
import { ROOT_UNIT } from "#/run-changed/index.ts";
import type { UnitPaths } from "#/run-changed/index.ts";

import { compatUnitOf } from "./compat-units.ts";

const unrelatedTo = Effect.fn(function* unrelatedTo(
  root: string,
  members: readonly string[],
  directory: string,
) {
  const files = yield* RepositoryFiles;
  const closure = yield* workspaceClosure(files.join(root, directory));
  const manifest = yield* readManifest(files.join(root, directory));
  const related = pipe(
    closure,
    Arr.map((reached) => files.relative(root, reached)),
  );
  const unrelated = pipe(
    members,
    Arr.filter((member) => !Arr.contains(related, member)),
  );
  const name = pipe(
    manifest,
    Option.flatMapNullishOr(({ name: declared }) => declared),
    Option.getOrElse(() => directory),
  );
  return { directory, name, unrelated } satisfies PackageUnit;
});

const checkedAmong = Effect.fn(function* checkedAmong(root: string, members: readonly string[]) {
  const files = yield* RepositoryFiles;
  return yield* Effect.filter(
    members,
    (name) => isChecked(files.join(root, name)).pipe(Effect.orElseSucceed(() => false)),
    { concurrency: 1 },
  );
});

const unitsAmong =
  (known: readonly PackageUnit[]) =>
  (directories: readonly string[]): readonly PackageUnit[] => {
    const byDirectory = Rec.fromIterableBy(known, ({ directory }) => directory);
    return pipe(
      directories,
      Arr.flatMap((directory) => Option.toArray(Rec.get(byDirectory, directory))),
    );
  };

/** @internal */
export const packageUnitsOf = Effect.fn(function* packageUnitsOf(
  root: string,
  units: readonly UnitPaths[],
) {
  const members = pipe(
    units,
    Arr.map(({ name }) => name),
    Arr.filter((name) => name !== ROOT_UNIT),
  );
  const checked = yield* checkedAmong(root, members);
  const shaken = yield* publicDirectories(root);
  const known = yield* Effect.forEach(
    Arr.dedupe([...checked, ...shaken]),
    (directory) => unrelatedTo(root, members, directory),
    { concurrency: 1 },
  );
  const unitsIn = unitsAmong(known);
  const workspaces = yield* Effect.forEach(unitsIn(checked), (unit) => compatUnitOf(root, unit), {
    concurrency: 1,
  });
  const inCi = yield* Config.Boolean("GITHUB_ACTIONS").pipe(Config.withDefault(false));
  const compat: CompatUnits = { workspaces, inCi };
  return { compat, treeShaking: unitsIn(shaken) };
});
