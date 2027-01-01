import type { describeFinding } from "@r_masseater/repo-kit/problem";
import { listConfigFiles, openWorkspace, withProject } from "@r_masseater/repo-kit/project";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, pipe } from "effect";

import {
  bundledDirectoriesOf,
  publicEntryCheckIn,
  withoutDataPackageValues,
} from "#/check-public-entries/index.ts";
import { SOURCE_CHECKS } from "#/source-checks/index.ts";

type Problem = Parameters<typeof describeFinding>[0];

type Workspace = Parameters<typeof withProject>[0];

/** @hime5 msch.source-files.concurrency */
const CONCURRENCY = 4;

const problemsIn = (
  workspace: Workspace,
  root: string,
): ((config: string) => Effect.Effect<readonly Problem[], never, RepositoryFiles>) =>
  Effect.fn(function* problemsOfWorkspace(
    config: string,
  ): Effect.fn.Return<readonly Problem[], never, RepositoryFiles> {
    const files = yield* RepositoryFiles;
    const directory = files.dirname(config);
    const bundled = yield* bundledDirectoriesOf(root, directory);
    const publicEntries = yield* publicEntryCheckIn(directory, bundled);
    const found = yield* withProject(workspace)(config)(({ checker, sourceFiles }) =>
      Effect.sync(() => {
        const checks = pipe(
          [...SOURCE_CHECKS, publicEntries],
          Arr.map((check) => check(checker)),
        );
        return pipe(
          sourceFiles,
          Arr.flatMap((file) =>
            pipe(
              checks,
              Arr.flatMap((check) => check(file)),
            ),
          ),
        );
      }),
    );
    return pipe(
      found,
      Option.getOrElse((): readonly Problem[] => []),
      withoutDataPackageValues,
    );
  });

const isSame = (left: Problem, right: Problem): boolean =>
  left.file === right.file &&
  left.line === right.line &&
  left.column === right.column &&
  left.rule === right.rule &&
  left.message === right.message;

/** @internal */
export const checkSources = Effect.fn(function* checkSources(root: string) {
  const workspace = yield* openWorkspace(root, "");
  const configs = yield* listConfigFiles(root);
  const found = yield* Effect.forEach(configs, problemsIn(workspace, root), {
    concurrency: CONCURRENCY,
  });
  return pipe(found, Arr.flatten, Arr.dedupeWith(isSame));
}, Effect.scoped);
