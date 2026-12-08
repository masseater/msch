import {
  Array as Arr,
  Effect,
  FileSystem,
  Option,
  Path,
  Stdio,
  Stream,
  String as Str,
  pipe,
} from "effect";
import type { PlatformError } from "effect";

import { addedFiles } from "./added-files.ts";
import type { Change } from "./added-files.ts";
import { fromTemplate } from "./apply-template.ts";
import { changeDrift, refDrift } from "./drift.ts";
import type { CiDrift } from "./drift.ts";
import { withFinishJob } from "./finish-jobs.ts";
import { rewriteDocument } from "./rewrite-document.ts";
import type { Rewritten } from "./rewrite-document.ts";
import { MAINTAIN_WORKFLOW_FILE } from "./shared-actions.ts";
import { TEMPLATE_WORKFLOWS } from "./template-workflows.ts";

/**
 * Directory of a repository's GitHub workflows.
 * @hime5 msch.sync-ci.workflows
 */
const WORKFLOWS = ".github/workflows";

/**
 * Directory of a repository's local composite actions.
 * @hime5 msch.sync-ci.actions
 */
const ACTIONS = ".github/actions";

/**
 * Matches YAML files among workflow directory entries.
 * @hime5 msch.sync-ci.yaml-file
 */
const YAML_FILE = /\.ya?ml$/u;

/**
 * File names GitHub accepts as a composite action definition.
 * @hime5 msch.sync-ci.action-files
 */
const ACTION_FILES: readonly string[] = ["action.yml", "action.yaml"];

/**
 * Option running file reads and writes one at a time.
 * @hime5 msch.sync-ci.sequential
 */
const SEQUENTIAL = { concurrency: 1 } as const;

/** A workflow or action file with its name and text. */
interface Source {
  readonly file: string;
  readonly name: string;
  readonly source: string;
}

/** A workflow or action together with how it is rewritten. */
interface Result extends Source {
  readonly rewritten: Rewritten;
}

/**
 * Platform services CI syncing needs to read and write files.
 * @internal
 */
export type Services = FileSystem.FileSystem | Path.Path;

/** Lists a directory's entries in order, or none when it is missing. */
const entriesOf = (
  directory: string,
): Effect.Effect<readonly string[], never, FileSystem.FileSystem> =>
  FileSystem.FileSystem.pipe(
    Effect.flatMap((fs) => fs.readDirectory(directory)),
    Effect.map((entries) => Arr.sort(entries, Str.Order)),
    Effect.orElseSucceed((): readonly string[] => []),
  );

/** Reads a workflow or action file into its name and text. */
const readSource = (
  file: string,
  name: string,
): Effect.Effect<Source, never, FileSystem.FileSystem> =>
  FileSystem.FileSystem.pipe(
    Effect.flatMap((fs) => fs.readFileString(file)),
    Effect.map((source) => ({ file, name, source })),
    Effect.orDie,
  );

/** Reads every YAML workflow of the repository. */
const workflowSources = (root: string): Effect.Effect<readonly Source[], never, Services> =>
  Effect.gen(function* readWorkflows() {
    const path = yield* Path.Path;
    const directory = path.join(root, WORKFLOWS);
    const entries = yield* entriesOf(directory);
    return yield* Effect.forEach(
      pipe(
        entries,
        Arr.filter((entry) => YAML_FILE.test(entry)),
      ),
      (entry) => readSource(path.join(directory, entry), entry),
      SEQUENTIAL,
    );
  });

/** Reads a local action's definition file when one exists. */
const actionFile = (
  directory: string,
  name: string,
): Effect.Effect<Option.Option<Source>, never, Services> =>
  Effect.gen(function* findActionFile() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const found = yield* Effect.findFirst(
      pipe(
        ACTION_FILES,
        Arr.map((file) => path.join(directory, name, file)),
      ),
      (candidate) => fs.exists(candidate).pipe(Effect.orElseSucceed(() => false)),
    );
    return yield* Option.match(found, {
      onNone: () => Effect.succeedNone,
      onSome: (file) => readSource(file, name).pipe(Effect.asSome),
    });
  });

/** Reads every local composite action of the repository. */
const actionSources = (root: string): Effect.Effect<readonly Source[], never, Services> =>
  Effect.gen(function* readActions() {
    const path = yield* Path.Path;
    const directory = path.join(root, ACTIONS);
    const names = yield* entriesOf(directory);
    const found = yield* Effect.forEach(names, (name) => actionFile(directory, name), SEQUENTIAL);
    return Arr.getSomes(found);
  });

/** Finds, by repeating to a fixed point, the local actions that end up calling the shared setup. */
const settle = (actions: readonly Source[], known: ReadonlySet<string>): ReadonlySet<string> => {
  const next = new Set(
    pipe(
      actions,
      Arr.filter(({ source }) => rewriteDocument({ source, localSetups: known }).includesSetup),
      Arr.map(({ name }) => name),
    ),
  );
  if (next.size === known.size) {
    return known;
  }
  return settle(actions, next);
};

/** Rewrites each file to use the shared actions, given which local actions already set up. */
const rewriteAll = (
  sources: readonly Source[],
  localSetups: ReadonlySet<string>,
): readonly Result[] =>
  pipe(
    sources,
    Arr.map((found) => ({
      ...found,
      rewritten: rewriteDocument({ source: found.source, localSetups }),
    })),
  );

/** Adds the finish job to each rewritten workflow. */
const finishedOnce = (results: readonly Result[]): readonly Result[] =>
  pipe(
    results,
    Arr.map((result) => ({
      ...result,
      rewritten: { ...result.rewritten, source: withFinishJob(result.rewritten.source) },
    })),
  );

/** Writes one changed file and prints which file was updated. */
const write = (
  root: string,
  { file, source }: Change,
): Effect.Effect<void, PlatformError.PlatformError, Services | Stdio.Stdio> =>
  Effect.gen(function* writeChanged() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    yield* fs.writeFileString(file, source);
    const stdio = yield* Stdio.Stdio;
    yield* Stream.make(`Updated ${path.relative(root, file)}\n`).pipe(
      Stream.run(stdio.stdout()),
      Effect.orDie,
    );
  });

/**
 * Empty plan for the ecosystems repository, whose CI defines the shared actions itself.
 * @hime5 msch.sync-ci.own-ci
 */
const OWN_CI: Planned = { changes: [], sources: [] };

/** Tells whether the repository hosts the shared workflows, so its CI must not be rewritten. */
const isHost = (root: string): Effect.Effect<boolean, never, Services> =>
  Effect.gen(function* findMaintainWorkflow() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    return yield* fs
      .exists(path.join(root, WORKFLOWS, MAINTAIN_WORKFLOW_FILE))
      .pipe(Effect.orElseSucceed(() => false));
  });

/**
 * Works out every file change that brings workflows and actions onto the shared CI, including files
 * to add.
 */
const planRewrites = (
  root: string,
  workflows: readonly Source[],
  actions: readonly Source[],
): Effect.Effect<Planned, never, Services> =>
  Effect.gen(function* planChanges() {
    const localSetups = settle(actions, new Set());
    const pinnedWorkflows = rewriteAll(workflows, localSetups);
    const rewrittenActions = rewriteAll(actions, localSetups);
    const usesSetup = pipe(
      [...rewrittenActions, ...pinnedWorkflows],
      Arr.some(({ rewritten }) => rewritten.includesSetup),
    );
    const rewrittenWorkflows = finishedOnce(pinnedWorkflows);
    const created = yield* addedFiles(
      { root, workflows: rewrittenWorkflows, usesSetup },
      localSetups,
    );
    const templates = pipe(
      TEMPLATE_WORKFLOWS,
      Arr.filter(() => usesSetup),
    );
    const changes = pipe(
      [...rewrittenActions, ...rewrittenWorkflows],
      Arr.map(({ file, name, rewritten, source }): Change => ({
        file,
        previous: source,
        setup: rewritten.source,
        source: withFinishJob(fromTemplate({ templates, name, source: rewritten.source })),
      })),
      Arr.filter(({ previous, source }) => previous !== source),
      Arr.filter(
        ({ file }) =>
          !pipe(
            created,
            Arr.some((change) => change.file === file),
          ),
      ),
      Arr.appendAll(created),
    );
    return { changes, sources: [...actions, ...workflows] };
  });

/** Plans the CI changes of a repository, or none for the host repository. */
const planned = (root: string): Effect.Effect<Planned, never, Services> =>
  Effect.gen(function* plan() {
    if (yield* isHost(root)) {
      return OWN_CI;
    }
    const workflows = yield* workflowSources(root);
    const actions = yield* actionSources(root);
    return yield* planRewrites(root, workflows, actions);
  });

/** The file changes CI syncing would make and the sources they came from. */
interface Planned {
  readonly changes: readonly Change[];
  readonly sources: readonly Source[];
}

/**
 * Lists how a repository's CI differs from what syncing would write and from the pinned commit.
 * @internal
 */
export const findCiDrift = (root: string): Effect.Effect<readonly CiDrift[], never, Services> =>
  planned(root).pipe(
    Effect.map(({ changes, sources }) => [...changeDrift(changes), ...refDrift(sources)]),
  );

/**
 * Writes every planned CI change into the repository.
 * @internal
 */
export const syncCi = (
  root: string,
): Effect.Effect<void, PlatformError.PlatformError, Services | Stdio.Stdio> =>
  planned(root).pipe(
    Effect.flatMap(({ changes }) =>
      Effect.forEach(changes, (change) => write(root, change), { ...SEQUENTIAL, discard: true }),
    ),
  );
