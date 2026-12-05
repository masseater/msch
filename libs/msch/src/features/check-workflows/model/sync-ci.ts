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

import { fromTemplate } from "./apply-template.ts";
import { addMaintainJob } from "./cache-workflow.ts";
import { changeDrift, refDrift } from "./drift.ts";
import type { CiDrift } from "./drift.ts";
import { rewriteDocument } from "./rewrite-document.ts";
import type { Rewritten } from "./rewrite-document.ts";
import { CACHE_WORKFLOW, CACHE_WORKFLOW_SOURCE, MAINTAIN_WORKFLOW_FILE } from "./shared-actions.ts";
import { TEMPLATE_WORKFLOWS } from "./template-workflows.ts";

const WORKFLOWS = ".github/workflows";
const ACTIONS = ".github/actions";
const YAML_FILE = /\.ya?ml$/u;
const ACTION_FILES: readonly string[] = ["action.yml", "action.yaml"];
const SEQUENTIAL = { concurrency: 1 } as const;

interface Source {
  readonly file: string;
  readonly name: string;
  readonly source: string;
}

interface Result extends Source {
  readonly rewritten: Rewritten;
}

interface Change {
  readonly file: string;
  readonly previous: string;
  readonly setup: string;
  readonly source: string;
}

/** @internal */
export type Services = FileSystem.FileSystem | Path.Path;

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
): readonly Result[] =>
  pipe(
    sources,
    Arr.map((found) => ({
      ...found,
      rewritten: rewriteDocument({ source: found.source, localSetups }),
    })),
  );

interface Outline {
  readonly root: string;
  readonly workflows: readonly Result[];
  readonly usesSetup: boolean;
}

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
          const maintained = addMaintainJob({
            source: rewritten.source,
            jobs: rewritten.jobs,
            telemetryNeeds: rewritten.telemetryNeeds,
          });
          return { file, previous: source, setup: maintained, source: maintained };
        },
      }),
    );
    return [added];
  });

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

const OWN_CI: Planned = { changes: [], sources: [] };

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
): Effect.Effect<Planned, never, Services> =>
  Effect.gen(function* planChanges() {
    const localSetups = settle(actions, new Set());
    const rewrittenWorkflows = rewriteAll(workflows, localSetups);
    const rewrittenActions = rewriteAll(actions, localSetups);
    const usesSetup = pipe(
      [...rewrittenActions, ...rewrittenWorkflows],
      Arr.some(({ rewritten }) => rewritten.includesSetup),
    );
    const created = yield* cacheWorkflow({ root, workflows: rewrittenWorkflows, usesSetup });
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
        source: fromTemplate({ templates, name, source: rewritten.source }),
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

const planned = (root: string): Effect.Effect<Planned, never, Services> =>
  Effect.gen(function* plan() {
    if (yield* isHost(root)) {
      return OWN_CI;
    }
    const workflows = yield* workflowSources(root);
    const actions = yield* actionSources(root);
    return yield* planRewrites(root, workflows, actions);
  });

interface Planned {
  readonly changes: readonly Change[];
  readonly sources: readonly Source[];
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
    Effect.flatMap(({ changes }) =>
      Effect.forEach(changes, (change) => write(root, change), { ...SEQUENTIAL, discard: true }),
    ),
  );
