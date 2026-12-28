import type { problemsInFiles } from "@r_masseater/msch-workspace/scanned-files";
import { Array as Arr, Effect, FileSystem, Option, Path, String as Str, pipe } from "effect";

import { addMaintainJob } from "./cache-workflow.ts";
import type { Stages } from "./drift.ts";
import { withFinishJob } from "./finish-jobs.ts";
import type { Rewritten } from "./rewrite-document.ts";
import { CACHE_WORKFLOW, CACHE_WORKFLOW_SOURCE } from "./shared-actions.ts";
import { VERIFY_RENOVATE_SOURCE, VERIFY_RENOVATE_WORKFLOW } from "./template-workflows.ts";

/** @hime5 msch.added-files.packages-file */
const PACKAGES_FILE = "linux-packages.txt";

/** @hime5 msch.added-files.workflows-dir */
const WORKFLOWS = ".github/workflows";

/** @hime5 msch.added-files.actions-dir */
const ACTIONS = ".github/actions";

/** @hime5 msch.added-files.planned */
export type Planned = Pick<
  Parameters<Parameters<typeof problemsInFiles>[2]>[0],
  "file" | "source"
> & {
  readonly name: string;
  readonly rewritten: Rewritten;
};

export type { Stages as Change } from "./drift.ts";

/** @internal */
export const packagesChange = (
  actions: string,
  localSetups: ReadonlySet<string>,
): Effect.Effect<readonly Stages[], never, FileSystem.FileSystem | Path.Path> =>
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
          Effect.map((source): readonly Stages[] => [
            { file: target, previous: "", setup: source, source },
          ]),
        ),
    });
  });

/**
 * @hime5 msch.added-files.outline
 * @internal
 */
export interface Outline {
  readonly root: string;
  readonly workflows: readonly Planned[];
  readonly usesSetup: boolean;
}

const cacheWorkflow = ({
  root,
  workflows,
  usesSetup,
}: Outline): Effect.Effect<readonly Stages[], never, Path.Path> =>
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
        onNone: (): Stages => ({
          file: path.join(root, WORKFLOWS, CACHE_WORKFLOW),
          previous: "",
          setup: CACHE_WORKFLOW_SOURCE,
          source: CACHE_WORKFLOW_SOURCE,
        }),
        onSome: ({ file, rewritten, source }): Stages => {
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

const verifyRenovateWorkflow = ({
  root,
  workflows,
}: Outline): Effect.Effect<readonly Stages[], never, Path.Path> =>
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

/** @internal */
export const addedFiles = (
  outline: Outline,
  localSetups: ReadonlySet<string>,
): Effect.Effect<readonly Stages[], never, FileSystem.FileSystem | Path.Path> =>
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
