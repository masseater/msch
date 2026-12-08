import { Array as Arr, Effect, FileSystem, Option, Path, String as Str, pipe } from "effect";

import { addMaintainJob } from "./cache-workflow.ts";
import { withFinishJob } from "./finish-jobs.ts";
import type { Rewritten } from "./rewrite-document.ts";
import { CACHE_WORKFLOW, CACHE_WORKFLOW_SOURCE } from "./shared-actions.ts";
import { VERIFY_RENOVATE_SOURCE, VERIFY_RENOVATE_WORKFLOW } from "./template-workflows.ts";

/**
 * File listing the apt packages that the shared setup action installs for native jobs.
 * @hime5 msch.added-files.packages-file
 */
const PACKAGES_FILE = "linux-packages.txt";

/**
 * Directory of a repository's GitHub Actions workflows.
 * @hime5 msch.added-files.workflows-dir
 */
const WORKFLOWS = ".github/workflows";

/**
 * Directory of a repository's own composite actions, searched for an old packages list.
 * @hime5 msch.added-files.actions-dir
 */
const ACTIONS = ".github/actions";

/**
 * A workflow that msch ci plans to rewrite, with its original text and the rewrite result.
 * @internal
 */
export interface Planned {
  readonly file: string;
  readonly name: string;
  readonly source: string;
  readonly rewritten: Rewritten;
}

/**
 * A file msch ci writes, with its text before, after the setup rewrite and in final form.
 * @internal
 */
export interface Change {
  readonly file: string;
  readonly previous: string;
  readonly setup: string;
  readonly source: string;
}

/**
 * Moves the packages list from a local setup action to the shared location when the repository does
 * not have it there yet.
 * @internal
 */
export const packagesChange = (
  actions: string,
  localSetups: ReadonlySet<string>,
): Effect.Effect<readonly Change[], never, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* planPackagesFile() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const target = path.join(path.dirname(actions), PACKAGES_FILE);
    const exists = (file: string): Effect.Effect<boolean> =>
      fs.exists(file).pipe(Effect.orElseSucceed(() => false));
    if (yield* exists(target)) {
      return [];
    }
    const names = Arr.sort(Arr.fromIterable(localSetups), Str.Order);
    const candidates = pipe(
      names,
      Arr.map((name) => path.join(actions, name, PACKAGES_FILE)),
    );
    const found = yield* Effect.findFirst(candidates, exists);
    return yield* Option.match(found, {
      onNone: () => Effect.succeed([]),
      onSome: (file) =>
        fs.readFileString(file).pipe(
          Effect.orDie,
          Effect.map((source): readonly Change[] => [
            { file: target, previous: "", setup: source, source },
          ]),
        ),
    });
  });

/**
 * Repository root, its planned workflow rewrites and whether any of them uses the shared setup.
 * @internal
 */
export interface Outline {
  readonly root: string;
  readonly workflows: readonly Planned[];
  readonly usesSetup: boolean;
}

/**
 * Adds the cache maintenance workflow, or its maintain and finished jobs to the existing one, when
 * setup is used and nothing calls it.
 */
const cacheWorkflow = ({
  root,
  workflows,
  usesSetup,
}: Outline): Effect.Effect<readonly Change[], never, Path.Path> =>
  Effect.gen(function* planCacheWorkflow() {
    const path = yield* Path.Path;
    if (
      !usesSetup ||
      pipe(
        workflows,
        Arr.some(({ rewritten }) => rewritten.callsMaintain),
      )
    ) {
      return [];
    }
    const added = pipe(
      workflows,
      Arr.findFirst(({ name }) => name === CACHE_WORKFLOW),
      Option.match({
        onNone: (): Change => ({
          file: path.join(root, WORKFLOWS, CACHE_WORKFLOW),
          previous: "",
          setup: CACHE_WORKFLOW_SOURCE,
          source: CACHE_WORKFLOW_SOURCE,
        }),
        onSome: ({ file, rewritten, source }): Change => {
          const maintained = withFinishJob(
            addMaintainJob({
              source: rewritten.source,
              jobs: rewritten.jobs,
            }),
          );
          return { file, previous: source, setup: maintained, source: maintained };
        },
      }),
    );
    return [added];
  });

/** Adds the shared Renovate config check workflow when the repository does not have one. */
const verifyRenovateWorkflow = ({
  root,
  workflows,
}: Outline): Effect.Effect<readonly Change[], never, Path.Path> =>
  Effect.gen(function* planVerifyRenovateWorkflow() {
    const path = yield* Path.Path;
    if (
      pipe(
        workflows,
        Arr.some(({ name }) => name === VERIFY_RENOVATE_WORKFLOW),
      )
    ) {
      return [];
    }
    return [
      {
        file: path.join(root, WORKFLOWS, VERIFY_RENOVATE_WORKFLOW),
        previous: "",
        setup: VERIFY_RENOVATE_SOURCE,
        source: VERIFY_RENOVATE_SOURCE,
      },
    ];
  });

/**
 * Lists the files msch ci adds beside the rewritten workflows once a repository uses the shared
 * setup.
 * @internal
 */
export const addedFiles = (
  outline: Outline,
  localSetups: ReadonlySet<string>,
): Effect.Effect<readonly Change[], never, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* planAddedFiles() {
    const path = yield* Path.Path;
    if (!outline.usesSetup) {
      return [];
    }
    const cache = yield* cacheWorkflow(outline);
    const verifyRenovate = yield* verifyRenovateWorkflow(outline);
    const packages = yield* packagesChange(path.join(outline.root, ACTIONS), localSetups);
    return [...cache, ...verifyRenovate, ...packages];
  });
