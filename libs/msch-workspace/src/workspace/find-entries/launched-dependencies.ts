import { NODE_MODULES_DIRECTORY } from "@r_masseater/glossary";
import { binEntriesOf } from "@r_masseater/pnpm-files";
import { readManifest } from "@r_masseater/repo-kit/package-dependencies";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, pipe } from "effect";

import { workspaceConfigOf } from "#/workspace/workspace-config-source.ts";

import type { DeclaringWorkspace, UsedDependencies } from "./declared-dependencies.ts";
import { programsIn } from "./launched-programs.ts";

/** @hime5 msch.launched-dependencies.read-concurrency */
const READ_CONCURRENCY = 16;

const runsOneOf = Effect.fn(function* runsOneOf(installed: string, programs: readonly string[]) {
  const manifest = yield* readManifest(installed);
  return pipe(
    Option.toArray(manifest),
    Arr.flatMap(binEntriesOf),
    Arr.some(([name]) => Arr.contains(programs, name)),
  );
});

const launchedBy = Effect.fn(function* launchedBy(
  root: string,
  { directory, declared }: DeclaringWorkspace,
  programs: readonly string[],
) {
  const files = yield* RepositoryFiles;
  return yield* Effect.filter(
    declared,
    (name) => runsOneOf(files.join(root, directory, NODE_MODULES_DIRECTORY, name), programs),
    { concurrency: READ_CONCURRENCY },
  );
});

const programsAt = Effect.fn(function* programsAt(root: string, directory: string) {
  const config = yield* workspaceConfigOf(root, directory);
  return pipe(
    Option.toArray(config),
    Arr.flatMap(({ program }) => programsIn(program)),
  );
});

/** @internal */
export const launchedIn = Effect.fn(function* launchedIn(
  root: string,
  own: DeclaringWorkspace,
  top: DeclaringWorkspace,
) {
  const programs = yield* programsAt(root, own.directory);
  if (Arr.isReadonlyArrayEmpty(programs)) {
    return [];
  }
  const used: readonly UsedDependencies[] = yield* Effect.forEach(
    Arr.dedupe([own, top]),
    (workspace) =>
      launchedBy(root, workspace, programs).pipe(
        Effect.map((names) => ({ directory: workspace.directory, names })),
      ),
    { concurrency: READ_CONCURRENCY },
  );
  return used;
});
