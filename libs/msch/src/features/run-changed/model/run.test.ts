import { layer } from "@effect/vitest";
import { RepositoryFiles, nodeServicesLayer } from "@r_masseater/repo-kit/repository-files";
import {
  FixtureFiles,
  fixtureLayer,
  gitRepositoryWith,
} from "@r_masseater/repo-kit/repository-fixtures";
import { Effect, Layer, Option, Record as Rec } from "effect";
import { expect } from "vite-plus/test";

import { runChanged } from "./run.ts";

/** @hime5 msch.test.run.files Fixture repository with root files, two apps and two libraries linked as workspaces. */
const FILES = {
  ".gitignore": "node_modules\n",
  ".github/workflows/ci.yml": "name: ci\n",
  "README.md": "# fixture\n",
  "package.json": '{"name":"root","devDependencies":{"lint":"workspace:*"}}',
  "pnpm-workspace.yaml": "packages:\n  - apps/*\n  - libs/*\n",
  "vite.config.ts": "export default {};\n",
  "apps/README.md": "# apps\n",
  "apps/a/package.json": '{"name":"a","dependencies":{"shared":"workspace:*"}}',
  "apps/a/src/index.ts": "export const a = 1;\n",
  "apps/b/package.json": '{"name":"b","dependencies":{"dep":"1.0.0"}}',
  "apps/b/src/index.ts": "export const b = 1;\n",
  "libs/lint/package.json": '{"name":"lint"}',
  "libs/lint/src/index.ts": "export const lint = 1;\n",
  "libs/shared/package.json": '{"name":"shared"}',
  "libs/shared/src/index.ts": "export const shared = 1;\n",
};

/** @hime5 msch.test.run.root-paths Paths outside workspaces that the command receives when one of them changes. */
const ROOT_PATHS =
  ".github .gitignore README.md apps/README.md package.json pnpm-workspace.yaml vite.config.ts";

/** @hime5 msch.test.run.record Script that appends the arguments it was given to a log file. */
const RECORD = String.raw`require("node:fs").appendFileSync(process.argv[1], process.argv.slice(2).join(" ") + "\n")`;

/** @hime5 msch.test.run.record-and-fail Script that logs its arguments and then exits with failure. */
const RECORD_AND_FAIL = `${RECORD}; process.exit(1)`;

/** @hime5 msch.test.run.everything Logged line of a run given no paths, meaning the whole repository. */
const EVERYTHING = "\n";

/** @hime5 msch.test.run.passed Exit code of a successful run. */
const PASSED = 0;

/** @hime5 msch.test.run.failed Exit code of a failed run. */
const FAILED = 1;

const installed = Effect.fn("installed")(function* installed(root: string, version: string) {
  const fixtures = yield* FixtureFiles;
  const files = yield* RepositoryFiles;
  const store = files.join(root, "node_modules", ".pnpm", `dep@${version}`, "node_modules", "dep");
  const link = files.join(root, "apps", "b", "node_modules", "dep");
  yield* fixtures.writeFile(files.join(store, "package.json"), '{"name":"dep"}');
  yield* files.removeFile(link);
  yield* fixtures.symlink(store, link);
});

/** @hime5 msch.test.run.repository Creates the fixture git repository with its workspace links and an installed dependency. */
const repository = Effect.gen(function* repository() {
  const fixtures = yield* FixtureFiles;
  const files = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith(FILES);
  yield* fixtures.symlink(
    files.join(root, "libs", "shared"),
    files.join(root, "apps", "a", "node_modules", "shared"),
  );
  yield* fixtures.symlink(
    files.join(root, "libs", "lint"),
    files.join(root, "node_modules", "lint"),
  );
  yield* installed(root, "1.0.0");
  return root;
});

const runsOf = Effect.fn("runsOf")(function* runsOf(
  script: string,
  change: (root: string) => Effect.Effect<void, never, FixtureFiles | RepositoryFiles>,
) {
  const files = yield* RepositoryFiles;
  const root = yield* repository;
  const runs = files.join(root, "node_modules", ".runs");
  const codes = [
    yield* runChanged(root, {
      command: ["node", "-e", script, runs],
      batchSources: Number.POSITIVE_INFINITY,
    }),
    yield* change(root).pipe(
      Effect.andThen(
        runChanged(root, {
          command: ["node", "-e", script, runs],
          batchSources: Number.POSITIVE_INFINITY,
        }),
      ),
    ),
  ];
  const recorded = yield* files.readFile(runs);
  return { codes, recorded: Option.getOrElse(recorded, () => "") };
});

const edited =
  (edits: Readonly<Record<string, string>>) =>
  (root: string): Effect.Effect<void, never, FixtureFiles | RepositoryFiles> =>
    Effect.gen(function* edit() {
      const fixtures = yield* FixtureFiles;
      const files = yield* RepositoryFiles;
      yield* Effect.forEach(
        Rec.toEntries(edits),
        ([file, source]) => fixtures.writeFile(files.join(root, file), source),
        { concurrency: 1, discard: true },
      );
    });

/** @hime5 msch.test.run.skips-when-nothing-changed A second run with no change skips the command after the first run covers everything. */
const skipsTheCommandWhenNothingChanged = Effect.gen(function* skipsTheCommandWhenNothingChanged() {
  const runs = yield* runsOf(RECORD, () => Effect.void);

  expect(runs).toStrictEqual({ codes: [PASSED, PASSED], recorded: EVERYTHING });
});

/** @hime5 msch.test.run.passes-changed-workspace-and-dependents Editing a library passes that library and the app depending on it. */
const passesTheChangedWorkspaceAndItsDependents = Effect.gen(
  function* passesTheChangedWorkspaceAndItsDependents() {
    const runs = yield* runsOf(
      RECORD,
      edited({ "libs/shared/src/index.ts": "export const shared = 2;\n" }),
    );

    expect(runs.recorded).toBe(`${EVERYTHING}apps/a libs/shared\n`);
  },
);

/** @hime5 msch.test.run.passes-root-paths Editing a file outside workspaces passes the root paths. */
const passesTheRootPathsWhenAFileOutsideWorkspacesChanges = Effect.gen(
  function* passesTheRootPathsWhenAFileOutsideWorkspacesChanges() {
    const runs = yield* runsOf(RECORD, edited({ "apps/README.md": "# changed\n" }));

    expect(runs.recorded).toBe(`${EVERYTHING}${ROOT_PATHS}\n`);
  },
);

/** @hime5 msch.test.run.runs-everything-on-shared-config Editing the root Vite config runs the command on the whole repository. */
const runsEverythingWhenSharedConfigurationChanges = Effect.gen(
  function* runsEverythingWhenSharedConfigurationChanges() {
    const runs = yield* runsOf(RECORD, edited({ "vite.config.ts": "export default { a: 1 };\n" }));

    expect(runs.recorded).toBe(`${EVERYTHING}${EVERYTHING}`);
  },
);

/** @hime5 msch.test.run.runs-everything-on-root-dependency Editing a workspace the root depends on runs the command on the whole repository. */
const runsEverythingWhenAWorkspaceTheRootUsesChanges = Effect.gen(
  function* runsEverythingWhenAWorkspaceTheRootUsesChanges() {
    const runs = yield* runsOf(
      RECORD,
      edited({ "libs/lint/src/index.ts": "export const lint = 2;\n" }),
    );

    expect(runs.recorded).toBe(`${EVERYTHING}${EVERYTHING}`);
  },
);

/** @hime5 msch.test.run.passes-workspace-with-changed-dependency Installing another version of a dependency passes the app that uses it. */
const passesTheWorkspaceWhoseInstalledDependencyChanged = Effect.gen(
  function* passesTheWorkspaceWhoseInstalledDependencyChanged() {
    const runs = yield* runsOf(RECORD, (root) => installed(root, "2.0.0"));

    expect(runs.recorded).toBe(`${EVERYTHING}apps/b\n`);
  },
);

/** @hime5 msch.test.run.batched Source limit small enough to split the fixture into several batches. */
const BATCHED = 2;

/** @hime5 msch.test.run.fail-in-one-batch Script that logs its arguments and fails only for the batch holding one app. */
const FAIL_IN_ONE_BATCH = String.raw`${RECORD}; if (process.argv.includes("apps/b")) process.exit(1)`;

const batchedRuns = Effect.fn("batchedRuns")(function* batchedRuns(script: string) {
  const files = yield* RepositoryFiles;
  const root = yield* repository;
  const runs = files.join(root, "node_modules", ".runs");
  const run = runChanged(root, {
    command: ["node", "-e", script, runs],
    batchSources: BATCHED,
  });
  const first = yield* run;
  const second = yield* run;
  const recorded = yield* files.readFile(runs);
  return { codes: [first, second], recorded: Option.getOrElse(recorded, () => "") };
});

/** @hime5 msch.test.run.runs-in-batches Splits the paths into batches when they exceed the source limit. */
const runsInBatchesWhenTheSourcesExceedTheLimit = Effect.gen(
  function* runsInBatchesWhenTheSourcesExceedTheLimit() {
    const runs = yield* batchedRuns(RECORD);

    expect(runs).toStrictEqual({
      codes: [PASSED, PASSED],
      recorded: `${ROOT_PATHS} apps/a\napps/b libs/lint\nlibs/shared\n`,
    });
  },
);

/** @hime5 msch.test.run.reruns-failed-batch After a batch fails, the next run repeats only that batch. */
const runsOnlyTheFailedBatchAgain = Effect.gen(function* runsOnlyTheFailedBatchAgain() {
  const runs = yield* batchedRuns(FAIL_IN_ONE_BATCH);

  expect(runs).toStrictEqual({
    codes: [FAILED, FAILED],
    recorded: `${ROOT_PATHS} apps/a\napps/b libs/lint\nlibs/shared\napps/b libs/lint\n`,
  });
});

/** @hime5 msch.test.run.runs-again-after-failure A failed run is not recorded as done, so the next run covers everything again. */
const runsAgainAfterAFailure = Effect.gen(function* runsAgainAfterAFailure() {
  const runs = yield* runsOf(RECORD_AND_FAIL, () => Effect.void);

  expect(runs).toStrictEqual({ codes: [FAILED, FAILED], recorded: `${EVERYTHING}${EVERYTHING}` });
});

layer(Layer.mergeAll(fixtureLayer, nodeServicesLayer))("msch changed", (it) => {
  it.effect("skips the command when nothing changed", () => skipsTheCommandWhenNothingChanged);

  it.effect(
    "passes the workspace that changed and the workspaces that depend on it",
    () => passesTheChangedWorkspaceAndItsDependents,
  );

  it.effect(
    "passes the paths outside workspaces when one of them changes",
    () => passesTheRootPathsWhenAFileOutsideWorkspacesChanges,
  );

  it.effect(
    "runs everything when a shared configuration file changes",
    () => runsEverythingWhenSharedConfigurationChanges,
  );

  it.effect(
    "runs everything when a workspace the root depends on changes",
    () => runsEverythingWhenAWorkspaceTheRootUsesChanges,
  );

  it.effect(
    "passes the workspace whose installed dependency changed",
    () => passesTheWorkspaceWhoseInstalledDependencyChanged,
  );

  it.effect("runs again after the command failed", () => runsAgainAfterAFailure);

  it.effect(
    "runs in batches when the sources exceed the limit",
    () => runsInBatchesWhenTheSourcesExceedTheLimit,
  );

  it.effect("runs only the failed batch again", () => runsOnlyTheFailedBatchAgain);
});
