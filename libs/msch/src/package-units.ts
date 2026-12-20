import { readManifest } from "@r_masseater/repo-kit/package-dependencies";
import { workspaceClosure } from "@r_masseater/repo-kit/project";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Config, Effect, Option, pipe } from "effect";

import { packedWorkspaces } from "#/package/index.ts";
import { isChecked } from "#/publish-workspace/index.ts";
import { ROOT_UNIT } from "#/run-changed/index.ts";
import type { UnitPaths } from "#/run-changed/index.ts";

import { compatUnitOf } from "./compat-units.ts";
import type { CompatUnits, PackageUnit } from "./unit-tasks.ts";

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

const derivedCompat = Effect.fn(function* derivedCompat(root: string, members: readonly string[]) {
  const files = yield* RepositoryFiles;
  const checked = yield* Effect.filter(
    members,
    (name) => isChecked(files.join(root, name)).pipe(Effect.orElseSucceed(() => false)),
    { concurrency: 1 },
  );
  const workspaces = yield* Effect.forEach(
    checked,
    (directory) =>
      unrelatedTo(root, members, directory).pipe(
        Effect.flatMap((unit) => compatUnitOf(root, unit)),
      ),
    { concurrency: 1 },
  );
  const inCi = yield* Config.Boolean("GITHUB_ACTIONS").pipe(Config.withDefault(false));
  return { workspaces, inCi } satisfies CompatUnits;
});

const derivedTreeShaking = Effect.fn(function* derivedTreeShaking(
  root: string,
  members: readonly string[],
) {
  const files = yield* RepositoryFiles;
  const packed = yield* packedWorkspaces(root);
  return yield* Effect.forEach(
    packed,
    ({ directory }) => unrelatedTo(root, members, files.relative(root, directory)),
    { concurrency: 1 },
  );
});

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
  const compat = yield* derivedCompat(root, members);
  const treeShaking = yield* derivedTreeShaking(root, members);
  return { compat, treeShaking };
});
