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
import { filledWith, knownOf, writesOf } from "./fill-plan.ts";
import type { Written } from "./fill-plan.ts";
import { withFinishJob } from "./finish-jobs.ts";
import type { PinnedServices } from "./pinned-catalog.ts";
import { finishedOnce, rewriterWith } from "./rewrite-sources.ts";
import type { Source } from "./rewrite-sources.ts";
import { ACTION_FILES, MAINTAIN_WORKFLOW_FILE, isYamlExtension } from "./shared-actions.ts";
import { TEMPLATE_WORKFLOWS } from "./template-workflows.ts";

/** @hime5 msch.sync-ci.workflows */
const WORKFLOWS = ".github/workflows";

/** @hime5 msch.sync-ci.actions */
const ACTIONS = ".github/actions";

/** @hime5 msch.sync-ci.sequential */
const SEQUENTIAL = { concurrency: 1 } as const;

/**
 * @hime5 msch.sync-ci.services
 * @internal
 */
export type Services = PinnedServices;

const entriesOf = (
  directory: string,
): Effect.Effect<readonly string[], never, FileSystem.FileSystem> =>
  FileSystem.FileSystem.pipe(
    Effect.flatMap((fs) => fs.readDirectory(directory)),
    Effect.map((entries) => Arr.sort(entries, Str.Order)),
    Effect.catchReason("PlatformError", "NotFound", () => Effect.succeed<readonly string[]>([])),
    Effect.orDie,
  );

const readSource = (
  file: string,
  name: string,
): Effect.Effect<Source, never, FileSystem.FileSystem> =>
  FileSystem.FileSystem.pipe(
    Effect.flatMap((fs) => fs.readFileString(file)),
    Effect.map((source) => ({ file, name, source })),
    Effect.orDie,
  );

const workflowSources = (root: string): Effect.Effect<readonly Source[], never, Services> =>
  Effect.gen(function* readWorkflows() {
    const path = yield* Path.Path;
    const directory = path.join(root, WORKFLOWS);
    const entries = yield* entriesOf(directory);
    return yield* Effect.forEach(
      pipe(
        entries,
        Arr.filter((entry) => isYamlExtension(path.extname(entry))),
      ),
      (entry) => readSource(path.join(directory, entry), entry),
      SEQUENTIAL,
    );
  });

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
      (candidate) =>
        fs.exists(candidate).pipe(
          Effect.catchReason("PlatformError", "BadResource", () => Effect.succeed(false)),
          Effect.orDie,
        ),
    );
    return yield* Option.match(found, {
      onNone: () => Effect.succeedNone,
      onSome: (file) => readSource(file, name).pipe(Effect.asSome),
    });
  });

const actionSources = (root: string): Effect.Effect<readonly Source[], never, Services> =>
  Effect.gen(function* readActions() {
    const path = yield* Path.Path;
    const directory = path.join(root, ACTIONS);
    const names = yield* entriesOf(directory);
    const found = yield* Effect.forEach(names, (name) => actionFile(directory, name), SEQUENTIAL);
    return Arr.getSomes(found);
  });

const write = (
  root: string,
  { file, source }: Written,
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

/** @hime5 msch.sync-ci.own-ci */
const OWN_CI: Planned = { changes: [], sources: [], writes: [] };

const isHost = (root: string): Effect.Effect<boolean, never, Services> =>
  Effect.gen(function* findMaintainWorkflow() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    return yield* fs.exists(path.join(root, WORKFLOWS, MAINTAIN_WORKFLOW_FILE)).pipe(Effect.orDie);
  });

const planRewrites = (
  root: string,
  workflows: readonly Source[],
  actions: readonly Source[],
): Effect.Effect<Pick<Planned, "changes">, never, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* planChanges() {
    const { localSetups, rewritten: rewrittenOf } = rewriterWith(actions);
    const pinnedWorkflows = rewrittenOf(workflows);
    const rewrittenActions = rewrittenOf(actions);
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
    return { changes };
  });

const planned = (root: string): Effect.Effect<Planned, never, Services> =>
  Effect.gen(function* plan() {
    if (yield* isHost(root)) {
      return OWN_CI;
    }
    const workflows = yield* workflowSources(root);
    const actions = yield* actionSources(root);
    const known = yield* knownOf(root, [...actions, ...workflows]);
    const fill = Arr.map(filledWith(known));
    const { changes } = yield* planRewrites(root, fill(workflows), fill(actions));
    const originals = [...actions, ...workflows];
    return { changes, sources: originals, writes: writesOf(originals, changes, known) };
  });

/** @hime5 msch.sync-ci.planned */
interface Planned {
  readonly changes: readonly Change[];
  readonly sources: readonly Source[];
  readonly writes: readonly Written[];
}

/** @internal */
export const findCiDrift = (root: string): Effect.Effect<readonly CiDrift[], never, Services> =>
  planned(root).pipe(
    Effect.map(({ changes, sources }) => [...changeDrift(changes), ...refDrift(sources)]),
  );

/** @internal */
export const syncCi = (
  root: string,
): Effect.Effect<void, PlatformError.PlatformError, Services | Stdio.Stdio> =>
  planned(root).pipe(
    Effect.flatMap(({ writes }) =>
      Effect.forEach(writes, (written) => write(root, written), { ...SEQUENTIAL, discard: true }),
    ),
  );
