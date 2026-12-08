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
import { rewriteDocument, setupDefaultsOf } from "./rewrite-document.ts";
import type { Rewritten } from "./rewrite-document.ts";
import { MAINTAIN_WORKFLOW_FILE } from "./shared-actions.ts";
import { TEMPLATE_WORKFLOWS } from "./template-workflows.ts";

/** @hime5 msch.sync-ci.workflows Directory of a repository's GitHub workflows. */
const WORKFLOWS = ".github/workflows";

/** @hime5 msch.sync-ci.actions Directory of a repository's local composite actions. */
const ACTIONS = ".github/actions";

/** @hime5 msch.sync-ci.yaml-file Matches YAML files among workflow directory entries. */
const YAML_FILE = /\.ya?ml$/u;

/** @hime5 msch.sync-ci.action-files File names GitHub accepts as a composite action definition. */
const ACTION_FILES: readonly string[] = ["action.yml", "action.yaml"];

/** @hime5 msch.sync-ci.sequential Option running file reads and writes one at a time. */
const SEQUENTIAL = { concurrency: 1 } as const;

interface Source {
  readonly file: string;
  readonly name: string;
  readonly source: string;
}

interface Result extends Source {
  readonly rewritten: Rewritten;
}

/** @internal */
export type Services = PinnedServices;

const entriesOf = (
  directory: string,
): Effect.Effect<readonly string[], never, FileSystem.FileSystem> =>
  FileSystem.FileSystem.pipe(
    Effect.flatMap((fs) => fs.readDirectory(directory)),
    Effect.map((entries) => Arr.sort(entries, Str.Order)),
    Effect.orElseSucceed((): readonly string[] => []),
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
        Arr.filter((entry) => YAML_FILE.test(entry)),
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
      (candidate) => fs.exists(candidate).pipe(Effect.orElseSucceed(() => false)),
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

const rewriteAll = (
  sources: readonly Source[],
  localSetups: ReadonlySet<string>,
  setupDefaults: ReturnType<typeof setupDefaultsOf>,
): readonly Result[] =>
  pipe(
    sources,
    Arr.map((found) => ({
      ...found,
      rewritten: rewriteDocument({ source: found.source, localSetups, setupDefaults }),
    })),
  );

const finishedOnce = (results: readonly Result[]): readonly Result[] =>
  pipe(
    results,
    Arr.map((result) => ({
      ...result,
      rewritten: { ...result.rewritten, source: withFinishJob(result.rewritten.source) },
    })),
  );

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

/** @hime5 msch.sync-ci.own-ci Empty plan for the ecosystems repository, whose CI defines the shared actions itself. */
const OWN_CI: Planned = { changes: [], sources: [], writes: [] };

const isHost = (root: string): Effect.Effect<boolean, never, Services> =>
  Effect.gen(function* findMaintainWorkflow() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    return yield* fs
      .exists(path.join(root, WORKFLOWS, MAINTAIN_WORKFLOW_FILE))
      .pipe(Effect.orElseSucceed(() => false));
  });

const planRewrites = (
  root: string,
  workflows: readonly Source[],
  actions: readonly Source[],
): Effect.Effect<Pick<Planned, "changes">, never, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* planChanges() {
    const localSetups = settle(actions, new Set());
    const setupDefaults = setupDefaultsOf(actions, localSetups);
    const pinnedWorkflows = rewriteAll(workflows, localSetups, setupDefaults);
    const rewrittenActions = rewriteAll(actions, localSetups, setupDefaults);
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
