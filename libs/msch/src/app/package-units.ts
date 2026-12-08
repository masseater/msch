import { workspaceClosure } from "@r_masseater/repo-kit/project";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Config, Effect, pipe } from "effect";

import { isChecked } from "#/features/publish-workspace/index.ts";
import type { UnitPaths } from "#/features/run-changed/index.ts";
import { packedWorkspaces } from "#/shared/package/index.ts";

import type { CompatUnits, PackageUnit } from "./unit-tasks.ts";

/** @hime5 msch.package-units.root-unit */
const ROOT_UNIT = ".";

const unrelatedTo = Effect.fn("unrelatedTo")(function* unrelatedTo(
  root: string,
  members: readonly string[],
  directory: string,
) {
  const files = yield* RepositoryFiles;
  const closure = yield* workspaceClosure(files.join(root, directory));
  const related = pipe(
    closure,
    Arr.map((reached) => files.relative(root, reached)),
  );
  const unrelated = pipe(
    members,
    Arr.filter((member) => !Arr.contains(related, member)),
  );
  return { directory, unrelated } satisfies PackageUnit;
});

const derivedCompat = Effect.fn("derivedCompat")(function* derivedCompat(
  root: string,
  members: readonly string[],
) {
  const files = yield* RepositoryFiles;
  const checked = yield* Effect.filter(
    members,
    (name) => isChecked(files.join(root, name)).pipe(Effect.orElseSucceed(() => false)),
    { concurrency: 1 },
  );
  const workspaces = yield* Effect.forEach(
    checked,
    (directory) => unrelatedTo(root, members, directory),
    { concurrency: 1 },
  );
  const inCi = yield* Config.Boolean("GITHUB_ACTIONS").pipe(Config.withDefault(false));
  return { workspaces, inCi } satisfies CompatUnits;
});

const derivedTreeShaking = Effect.fn("derivedTreeShaking")(function* derivedTreeShaking(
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

export const packageUnitsOf = Effect.fn("packageUnitsOf")(function* packageUnitsOf(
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
