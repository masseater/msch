import { layer } from "@effect/vitest";
import { nodeServicesLayer } from "@r_masseater/repo-kit/node-repository-files";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import {
  FixtureFiles,
  fixtureLayer,
  gitRepositoryWith,
} from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Layer, Option, Record as Rec, Ref } from "effect";
import { expect } from "vite-plus/test";

import { runChanged } from "./run.ts";

/** @hime5 msch.test.run.files */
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

/** @hime5 msch.test.run.installed-lock-file */
const INSTALLED_LOCK_FILE = "node_modules/.pnpm/lock.yaml";

/** @hime5 msch.test.run.install-state-file */
const INSTALL_STATE_FILE = "node_modules/.pnpm-workspace-state-v1.json";

/** @hime5 msch.test.run.installation */
interface Installation {
  readonly dep: string;
  readonly leaf: string;
  readonly importers: string;
}

/** @hime5 msch.test.run.first-installation */
const FIRST_INSTALLATION: Installation = {
  dep: "1.0.0",
  leaf: "4.0.0",
  importers: `
  apps/a:
    dependencies:
      shared:
        specifier: workspace:*
        version: link:../../libs/shared
`,
};

const lockfileOf = ({ dep, leaf, importers }: Installation): string => `lockfileVersion: '9.0'

importers:

  .:
    devDependencies:
      lint:
        specifier: workspace:*
        version: link:libs/lint
${importers}
  apps/b:
    dependencies:
      dep:
        specifier: ${dep}
        version: ${dep}

  libs/lint: {}

  libs/shared: {}

packages:

  dep@${dep}:
    resolution: {integrity: sha512-dep}

  leaf@${leaf}:
    resolution: {integrity: sha512-leaf}

snapshots:

  dep@${dep}:
    dependencies:
      leaf: ${leaf}

  leaf@${leaf}: {}
`;

/** @hime5 msch.test.run.root-paths */
const ROOT_PATHS =
  ".github .gitignore README.md apps/README.md package.json pnpm-workspace.yaml vite.config.ts";

/** @hime5 msch.test.run.arguments */
const ARGUMENTS = 'const fs = require("node:fs"); const [, runs, ...paths] = process.argv;';

/** @hime5 msch.test.run.record */
const RECORD = String.raw`${ARGUMENTS} fs.appendFileSync(runs, paths.join(" ") + "\n");`;

/** @hime5 msch.test.run.mark-file */
const MARK_FILE = "node_modules/.msch/changed-run";

/** @hime5 msch.test.run.record-the-mark */
const RECORD_THE_MARK = `${ARGUMENTS} fs.appendFileSync(runs, fs.readFileSync("${MARK_FILE}"));`;

/** @hime5 msch.test.run.record-and-fail */
const RECORD_AND_FAIL = `${RECORD} process.exit(1);`;

/** @hime5 msch.test.run.edit */
const EDIT = String.raw`fs.writeFileSync("apps/b/src/index.ts", "export const b = 2;\n");`;

/** @hime5 msch.test.run.put-back */
const PUT_BACK = String.raw`fs.writeFileSync("apps/b/src/index.ts", "export const b = 1;\n");`;

/** @hime5 msch.test.run.edit-in-first-run */
const EDIT_IN_FIRST_RUN = `${RECORD} if (paths.length === 0) { ${EDIT} }`;

/** @hime5 msch.test.run.edit-and-put-back-in-first-run */
const EDIT_AND_PUT_BACK_IN_FIRST_RUN = `${RECORD} if (paths.length === 0) { ${EDIT} ${PUT_BACK} }`;

/** @hime5 msch.test.run.edit-another-workspace */
const EDIT_ANOTHER_WORKSPACE = `${RECORD} if (paths.includes("apps/a")) { ${EDIT} }`;

/** @hime5 msch.test.run.rewrite-in-every-run */
const REWRITE_IN_EVERY_RUN = `${RECORD} ${PUT_BACK}`;

/** @hime5 msch.test.run.remove */
const REMOVE = `fs.rmSync("apps/b/package.json"); fs.rmSync("apps/b/src", { recursive: true });`;

/** @hime5 msch.test.run.remove-in-first-run */
const REMOVE_IN_FIRST_RUN = `${RECORD} if (paths.length === 0) { ${REMOVE} }`;

/** @hime5 msch.test.run.append-in-every-run */
const APPEND_IN_EVERY_RUN = String.raw`${RECORD} fs.appendFileSync("apps/b/src/index.ts", "\n");`;

/** @hime5 msch.test.run.install */
const INSTALL = `const lock = "${INSTALLED_LOCK_FILE}"; fs.writeFileSync(lock, fs.readFileSync(lock, "utf8").replaceAll("4.0.0", "4.0.1"));`;

/** @hime5 msch.test.run.install-in-first-run */
const INSTALL_IN_FIRST_RUN = `${RECORD} if (paths.length === 0) { ${INSTALL} }`;

/** @hime5 msch.test.run.everything */
const EVERYTHING = "\n";

/** @hime5 msch.test.run.runtime */
const RUNTIME = "linux x64 v26.13.1";

/** @hime5 msch.test.run.passed */
const PASSED = 0;

/** @hime5 msch.test.run.failed */
const FAILED = 1;

/** @hime5 msch.test.run.change */
type Change = (root: string) => Effect.Effect<void, never, FixtureFiles | RepositoryFiles>;

/** @hime5 msch.test.run.scenario */
interface Scenario {
  readonly script: string;
  readonly before?: Change;
  readonly between?: Change;
  readonly laterRuntime?: string;
}

const nothing: Change = () => Effect.void;

const edited =
  (edits: Readonly<Record<string, string>>): Change =>
  (root) =>
    Effect.gen(function* edit() {
      const fixtures = yield* FixtureFiles;
      const files = yield* RepositoryFiles;
      yield* Effect.forEach(
        Rec.toEntries(edits),
        ([file, source]) => fixtures.writeFile(files.join(root, file), source),
        { concurrency: 1, discard: true },
      );
    });

const removed =
  (file: string): Change =>
  (root) =>
    Effect.gen(function* remove() {
      const files = yield* RepositoryFiles;
      yield* files.removeFile(files.join(root, file));
    });

const linked =
  (target: string, link: string): Change =>
  (root) =>
    Effect.gen(function* replaceLink() {
      const fixtures = yield* FixtureFiles;
      const files = yield* RepositoryFiles;
      yield* files.removeFile(files.join(root, link));
      yield* fixtures.symlink(files.join(root, target), files.join(root, link));
    });

const inOrder =
  (...changes: readonly Change[]): Change =>
  (root) =>
    Effect.forEach(changes, (change) => change(root), { concurrency: 1, discard: true });

const installed = (changed: Partial<Installation>): Change => {
  const installation = { ...FIRST_INSTALLATION, ...changed };
  const store = `node_modules/.pnpm/dep@${installation.dep}/node_modules/dep`;
  return inOrder(
    edited({
      [`${store}/package.json`]: '{"name":"dep"}',
      [INSTALLED_LOCK_FILE]: lockfileOf(installation),
      [INSTALL_STATE_FILE]: "{}",
    }),
    linked(store, "apps/b/node_modules/dep"),
  );
};

/** @hime5 msch.test.run.first-install */
const firstInstall = inOrder(
  linked("libs/shared", "apps/a/node_modules/shared"),
  linked("libs/lint", "node_modules/lint"),
  installed({}),
);

/** @hime5 msch.test.run.repository */
const repository = Effect.gen(function* repository() {
  const root = yield* gitRepositoryWith(FILES);
  yield* firstInstall(root);
  return root;
});

const runsIn = Effect.fn(function* runsIn(
  root: string,
  { script, before = nothing, between = nothing, laterRuntime = RUNTIME }: Scenario,
) {
  const files = yield* RepositoryFiles;
  const runs = files.join(root, "node_modules", ".runs");
  const runOn = (runtime: string): ReturnType<typeof runChanged> =>
    runChanged(root, {
      command: ["node", "-e", script, runs],
      runtime,
    });
  const codes = [
    yield* before(root).pipe(Effect.andThen(runOn(RUNTIME))),
    yield* between(root).pipe(Effect.andThen(runOn(laterRuntime))),
  ];
  const recorded = yield* files.readFile(runs);
  return { codes, recorded: Option.getOrElse(recorded, () => "") };
});

const runsOf = Effect.fn(function* runsOf(scenario: Scenario) {
  const root = yield* repository;
  return yield* runsIn(root, scenario);
});

/** @hime5 msch.test.run.skips-when-nothing-changed */
const skipsTheCommandWhenNothingChanged = Effect.gen(function* skipsTheCommandWhenNothingChanged() {
  const runs = yield* runsOf({ script: RECORD });

  expect(runs).toStrictEqual({ codes: [PASSED, PASSED], recorded: EVERYTHING });
});

/** @hime5 msch.test.run.leaves-another-mark-at-every-run */
const leavesAnotherMarkAtEveryRun = Effect.gen(function* leavesAnotherMarkAtEveryRun() {
  const files = yield* RepositoryFiles;
  const root = yield* repository;
  const { recorded } = yield* runsIn(root, { script: RECORD_THE_MARK });
  const mark = yield* files.readFile(files.join(root, MARK_FILE));

  expect(recorded).not.toBe("");
  expect(Option.getOrThrow(mark)).not.toBe(recorded);
});

/** @hime5 msch.test.run.runs-everything-on-another-runtime */
const runsEverythingOnAnotherRuntime = Effect.gen(function* runsEverythingOnAnotherRuntime() {
  const runs = yield* runsOf({ script: RECORD, laterRuntime: "linux x64 v26.14.0" });

  expect(runs.recorded).toBe(`${EVERYTHING}${EVERYTHING}`);
});

/** @hime5 msch.test.run.runs-again-what-was-edited */
const runsAWorkspaceEditedDuringTheRunAgain = Effect.gen(
  function* runsAWorkspaceEditedDuringTheRunAgain() {
    const runs = yield* runsOf({
      script: EDIT_IN_FIRST_RUN,
      between: edited({ "apps/b/src/index.ts": FILES["apps/b/src/index.ts"] }),
    });

    expect(runs).toStrictEqual({
      codes: [PASSED, PASSED],
      recorded: `${EVERYTHING}apps/b\napps/b\n`,
    });
  },
);

/** @hime5 msch.test.run.runs-again-what-was-put-back */
const runsAWorkspaceEditedAndPutBackDuringTheRunAgain = Effect.gen(
  function* runsAWorkspaceEditedAndPutBackDuringTheRunAgain() {
    const runs = yield* runsOf({ script: EDIT_AND_PUT_BACK_IN_FIRST_RUN });

    expect(runs).toStrictEqual({
      codes: [PASSED, PASSED],
      recorded: `${EVERYTHING}apps/b\n`,
    });
  },
);

/** @hime5 msch.test.run.runs-again-what-was-removed */
const runsAWorkspaceRemovedDuringTheRunWhenItIsBack = Effect.gen(
  function* runsAWorkspaceRemovedDuringTheRunWhenItIsBack() {
    const runs = yield* runsOf({
      script: REMOVE_IN_FIRST_RUN,
      between: edited({
        "apps/b/package.json": FILES["apps/b/package.json"],
        "apps/b/src/index.ts": FILES["apps/b/src/index.ts"],
      }),
    });

    expect(runs).toStrictEqual({ codes: [PASSED, PASSED], recorded: `${EVERYTHING}apps/b\n` });
  },
);

/** @hime5 msch.test.run.runs-another-workspace-that-was-edited */
const runsAWorkspaceEditedWhileAnotherRan = Effect.gen(
  function* runsAWorkspaceEditedWhileAnotherRan() {
    const runs = yield* runsOf({
      script: EDIT_ANOTHER_WORKSPACE,
      between: edited({ "apps/a/src/index.ts": "export const a = 2;\n" }),
    });

    expect(runs).toStrictEqual({
      codes: [PASSED, PASSED],
      recorded: `${EVERYTHING}apps/a\napps/b\n`,
    });
  },
);

/** @hime5 msch.test.run.accepts-files-the-command-rewrites */
const acceptsACommandThatRewritesTheSameFiles = Effect.gen(
  function* acceptsACommandThatRewritesTheSameFiles() {
    const runs = yield* runsOf({ script: REWRITE_IN_EVERY_RUN });

    expect(runs).toStrictEqual({
      codes: [PASSED, PASSED],
      recorded: `${EVERYTHING}apps/b\n`,
    });
  },
);

/** @hime5 msch.test.run.fails-while-files-keep-changing */
const failsWhileFilesKeepChanging = Effect.gen(function* failsWhileFilesKeepChanging() {
  const runs = yield* runsOf({ script: APPEND_IN_EVERY_RUN });

  expect(runs).toStrictEqual({
    codes: [FAILED, FAILED],
    recorded: `${EVERYTHING}apps/b\napps/b\napps/b\n`,
  });
});

/** @hime5 msch.test.run.runs-everything-without-a-listing */
const runsEverythingWhereGitListsNothing = Effect.gen(
  function* runsEverythingWhereGitListsNothing() {
    const runs = yield* runsOf({ script: RECORD, before: edited({ ".git/index": "broken" }) });

    expect(runs).toStrictEqual({
      codes: [PASSED, PASSED],
      recorded: `${EVERYTHING}${EVERYTHING}`,
    });
  },
);

/** @hime5 msch.test.run.passes-changed-workspace-and-dependents */
const passesTheChangedWorkspaceAndItsDependents = Effect.gen(
  function* passesTheChangedWorkspaceAndItsDependents() {
    const runs = yield* runsOf({
      script: RECORD,
      between: edited({ "libs/shared/src/index.ts": "export const shared = 2;\n" }),
    });

    expect(runs.recorded).toBe(`${EVERYTHING}apps/a libs/shared\n`);
  },
);

/** @hime5 msch.test.run.passes-root-paths */
const passesTheRootPathsWhenAFileOutsideWorkspacesChanges = Effect.gen(
  function* passesTheRootPathsWhenAFileOutsideWorkspacesChanges() {
    const runs = yield* runsOf({
      script: RECORD,
      between: edited({ "apps/README.md": "# changed\n" }),
    });

    expect(runs.recorded).toBe(`${EVERYTHING}${ROOT_PATHS}\n`);
  },
);

/** @hime5 msch.test.run.runs-everything-on-shared-config */
const runsEverythingWhenSharedConfigurationChanges = Effect.gen(
  function* runsEverythingWhenSharedConfigurationChanges() {
    const runs = yield* runsOf({
      script: RECORD,
      between: edited({ "vite.config.ts": "export default { a: 1 };\n" }),
    });

    expect(runs.recorded).toBe(`${EVERYTHING}${EVERYTHING}`);
  },
);

/** @hime5 msch.test.run.runs-everything-on-root-dependency */
const runsEverythingWhenAWorkspaceTheRootUsesChanges = Effect.gen(
  function* runsEverythingWhenAWorkspaceTheRootUsesChanges() {
    const runs = yield* runsOf({
      script: RECORD,
      between: edited({ "libs/lint/src/index.ts": "export const lint = 2;\n" }),
    });

    expect(runs.recorded).toBe(`${EVERYTHING}${EVERYTHING}`);
  },
);

/** @hime5 msch.test.run.passes-workspace-with-changed-dependency */
const passesTheWorkspaceWhoseInstalledDependencyChanged = Effect.gen(
  function* passesTheWorkspaceWhoseInstalledDependencyChanged() {
    const runs = yield* runsOf({ script: RECORD, between: installed({ dep: "2.0.0" }) });

    expect(runs.recorded).toBe(`${EVERYTHING}apps/b\n`);
  },
);

/** @hime5 msch.test.run.passes-workspace-with-changed-indirect-dependency */
const passesTheWorkspaceWhoseIndirectDependencyChanged = Effect.gen(
  function* passesTheWorkspaceWhoseIndirectDependencyChanged() {
    const runs = yield* runsOf({ script: RECORD, between: installed({ leaf: "4.0.1" }) });

    expect(runs.recorded).toBe(`${EVERYTHING}apps/b\n`);
  },
);

/** @hime5 msch.test.run.runs-again-what-an-install-changed */
const runsAWorkspaceAgainWhosePackagesChangedDuringTheRun = Effect.gen(
  function* runsAWorkspaceAgainWhosePackagesChangedDuringTheRun() {
    const runs = yield* runsOf({ script: INSTALL_IN_FIRST_RUN });

    expect(runs).toStrictEqual({
      codes: [PASSED, PASSED],
      recorded: `${EVERYTHING}apps/b\n`,
    });
  },
);

/** @hime5 msch.test.run.runs-everything-during-an-install */
const runsEverythingWhileAnInstallRuns = Effect.gen(function* runsEverythingWhileAnInstallRuns() {
  const runs = yield* runsOf({ script: RECORD, before: removed(INSTALL_STATE_FILE) });

  expect(runs).toStrictEqual({
    codes: [PASSED, PASSED],
    recorded: `${EVERYTHING}${EVERYTHING}`,
  });
});

/** @hime5 msch.test.run.runs-what-is-not-installed */
const runsAWorkspaceThatIsNotInstalledEveryTime = Effect.gen(
  function* runsAWorkspaceThatIsNotInstalledEveryTime() {
    const runs = yield* runsOf({
      script: RECORD,
      before: edited({
        "apps/c/package.json": '{"name":"c"}',
        "apps/c/src/index.ts": "export const c = 1;\n",
      }),
    });

    expect(runs).toStrictEqual({
      codes: [PASSED, PASSED],
      recorded: `${EVERYTHING}apps/c\n`,
    });
  },
);

const git =
  (...args: readonly string[]): Change =>
  (root) =>
    Effect.gen(function* runGit() {
      const files = yield* RepositoryFiles;
      const output = yield* files.gitOutput(root, args);

      expect(Option.isSome(output)).toBe(true);
    });

/** @hime5 msch.test.run.skips-what-passed-before-git-add */
const skipsAFileThatPassedBeforeItWasAddedToGit = Effect.gen(
  function* skipsAFileThatPassedBeforeItWasAddedToGit() {
    const runs = yield* runsOf({
      script: RECORD,
      before: edited({ "apps/b/src/added.ts": "export const added = 1;\n" }),
      between: git("add", "--all"),
    });

    expect(runs.recorded).toBe(EVERYTHING);
  },
);

/** @hime5 msch.test.run.passes-workspace-with-executable */
const passesTheWorkspaceWhoseFileBecameExecutable = Effect.gen(
  function* passesTheWorkspaceWhoseFileBecameExecutable() {
    const runs = yield* runsOf({
      script: RECORD,
      between: git("update-index", "--chmod=+x", "apps/b/src/index.ts"),
    });

    expect(runs.recorded).toBe(`${EVERYTHING}apps/b\n`);
  },
);

/** @hime5 msch.test.run.passes-workspace-with-moved-link */
const passesTheWorkspaceWhoseLinkPointsElsewhere = Effect.gen(
  function* passesTheWorkspaceWhoseLinkPointsElsewhere() {
    const runs = yield* runsOf({
      script: RECORD,
      before: linked("libs/shared/src", "apps/b/source"),
      between: linked("libs/lint/src", "apps/b/source"),
    });

    expect(runs.recorded).toBe(`${EVERYTHING}apps/b\n`);
  },
);

/** @hime5 msch.test.run.nested-importers */
const NESTED_IMPORTERS = `
  apps/a:
    dependencies:
      nested:
        specifier: workspace:*
        version: link:../b/examples/nested

  apps/b/examples/nested: {}
`;

/** @hime5 msch.test.run.nested-workspace */
const nestedWorkspace = inOrder(
  edited({
    "pnpm-workspace.yaml": "packages:\n  - apps/*\n  - apps/b/examples/*\n  - libs/*\n",
    "apps/a/package.json": '{"name":"a","dependencies":{"nested":"workspace:*"}}',
    "apps/b/examples/nested/package.json": '{"name":"nested"}',
    "apps/b/examples/nested/src/index.ts": "export const nested = 1;\n",
  }),
  linked("apps/b/examples/nested", "apps/a/node_modules/nested"),
  installed({ importers: NESTED_IMPORTERS }),
);

/** @hime5 msch.test.run.passes-dependents-of-nested-workspace */
const passesTheDependentsOfANestedWorkspace = Effect.gen(
  function* passesTheDependentsOfANestedWorkspace() {
    const runs = yield* runsOf({
      script: RECORD,
      before: nestedWorkspace,
      between: edited({ "apps/b/examples/nested/src/index.ts": "export const nested = 2;\n" }),
    });

    expect(runs.recorded).toBe(`${EVERYTHING}apps/a apps/b/examples/nested\n`);
  },
);

/** @hime5 msch.test.run.root-importers */
const ROOT_IMPORTERS = `
  apps/a:
    dependencies:
      root:
        specifier: workspace:*
        version: link:../..
`;

/** @hime5 msch.test.run.workspace-that-uses-the-root-package */
const workspaceThatUsesTheRootPackage = inOrder(
  edited({ "apps/a/package.json": '{"name":"a","dependencies":{"root":"workspace:*"}}' }),
  linked(".", "apps/a/node_modules/root"),
  installed({ importers: ROOT_IMPORTERS }),
);

/** @hime5 msch.test.run.passes-dependents-of-the-root-package */
const passesTheDependentsOfTheRootPackage = Effect.gen(
  function* passesTheDependentsOfTheRootPackage() {
    const runs = yield* runsOf({
      script: RECORD,
      before: workspaceThatUsesTheRootPackage,
      between: edited({ "README.md": "# changed\n" }),
    });

    expect(runs.recorded).toBe(`${EVERYTHING}${ROOT_PATHS} apps/a\n`);
  },
);

/** @hime5 msch.test.run.runs-everything-on-rust-lockfile */
const runsEverythingWhenTheRustLockfileChanges = Effect.gen(
  function* runsEverythingWhenTheRustLockfileChanges() {
    const runs = yield* runsOf({
      script: RECORD,
      between: edited({ "Cargo.lock": "version = 4\n" }),
    });

    expect(runs.recorded).toBe(`${EVERYTHING}${EVERYTHING}`);
  },
);

const reading = (path: string): string =>
  `const DATA = new URL("${path}", import.meta.url).pathname;\nread(DATA);\n`;

/** @hime5 msch.test.run.passes-test-that-reads-a-workspace */
const passesTheWorkspaceWhoseTestReadsAnother = Effect.gen(
  function* passesTheWorkspaceWhoseTestReadsAnother() {
    const runs = yield* runsOf({
      script: RECORD,
      before: edited({
        "apps/b/src/data.test.ts": reading("../../../libs/shared/data.json"),
        "libs/shared/data.json": "1",
      }),
      between: edited({ "libs/shared/data.json": "2" }),
    });

    expect(runs.recorded).toBe(`${EVERYTHING}apps/a apps/b libs/shared\n`);
  },
);

/** @hime5 msch.test.run.climbing-sources */
const CLIMBING_SOURCES = [
  'read(join(dirname(dirname(dirname(import.meta.dirname))), "libs/shared/data.json"));\n',
  'const ROOT = new URL("../../..", import.meta.url);\nread(new URL("libs/shared/data.json", ROOT));\n',
];

/** @hime5 msch.test.run.passes-test-that-climbs */
const passesTheWorkspaceWhoseTestClimbs = Effect.gen(function* passesTheWorkspaceWhoseTestClimbs() {
  const recorded = yield* Effect.forEach(
    CLIMBING_SOURCES,
    (source) =>
      runsOf({
        script: RECORD,
        before: edited({ "apps/b/src/data.test.ts": source, "libs/shared/data.json": "1" }),
        between: edited({ "libs/shared/data.json": "2" }),
      }).pipe(Effect.map((runs) => runs.recorded)),
    { concurrency: 1 },
  );

  expect(recorded).toStrictEqual([
    `${EVERYTHING}apps/a apps/b libs/shared\n`,
    `${EVERYTHING}apps/a apps/b libs/shared\n`,
  ]);
});

/** @hime5 msch.test.run.sources-with-one-name-twice */
const ONE_NAME_TWICE = [
  'it("own", () => { const place = join(import.meta.dirname, "own.json"); read(place); });\n',
  'it("shared", () => { const place = join(import.meta.dirname, "../../../libs/shared/data.json"); read(place); });\n',
];

/** @hime5 msch.test.run.passes-test-with-one-name-twice */
const passesTheWorkspaceWhoseTestsShareAName = Effect.gen(
  function* passesTheWorkspaceWhoseTestsShareAName() {
    const { recorded } = yield* runsOf({
      script: RECORD,
      before: edited({
        "apps/b/src/data.test.ts": Arr.join(ONE_NAME_TWICE, ""),
        "libs/shared/data.json": "1",
      }),
      between: edited({ "libs/shared/data.json": "2" }),
    });

    expect(recorded).toBe(`${EVERYTHING}apps/a apps/b libs/shared\n`);
  },
);

/** @hime5 msch.test.run.passes-test-that-reads-a-root-file */
const passesTheWorkspaceWhoseTestReadsAFileOutsideWorkspaces = Effect.gen(
  function* passesTheWorkspaceWhoseTestReadsAFileOutsideWorkspaces() {
    const before = edited({ "apps/b/src/readme.test.ts": reading("../../README.md") });
    const read = yield* runsOf({
      script: RECORD,
      before,
      between: edited({ "apps/README.md": "# changed\n" }),
    });
    const other = yield* runsOf({
      script: RECORD,
      before,
      between: edited({ "README.md": "# changed\n" }),
    });

    expect([read.recorded, other.recorded]).toStrictEqual([
      `${EVERYTHING}${ROOT_PATHS} apps/b\n`,
      `${EVERYTHING}${ROOT_PATHS}\n`,
    ]);
  },
);

/** @hime5 msch.test.run.passes-test-that-reads-everything */
const passesTheWorkspaceWhoseTestReadsTheRepository = Effect.gen(
  function* passesTheWorkspaceWhoseTestReadsTheRepository() {
    const root = "export const ROOT = path.resolve(import.meta.dirname, '../../..');\n";
    const between = edited({ "libs/shared/src/index.ts": "export const shared = 2;\n" });
    const inTest = yield* runsOf({
      script: RECORD,
      before: edited({ "apps/b/src/root.test.ts": root }),
      between,
    });
    const inSource = yield* runsOf({
      script: RECORD,
      before: edited({ "apps/b/src/root.ts": root }),
      between,
    });

    expect([inTest.recorded, inSource.recorded]).toStrictEqual([
      `${EVERYTHING}apps/a apps/b libs/shared\n`,
      `${EVERYTHING}apps/a libs/shared\n`,
    ]);
  },
);

/** @hime5 msch.test.run.passes-users-of-a-source-that-reads-a-workspace */
const passesTheWorkspacesThatUseASourceThatReadsAnother = Effect.gen(
  function* passesTheWorkspacesThatUseASourceThatReadsAnother() {
    const runs = yield* runsOf({
      script: RECORD,
      before: edited({
        "apps/b/data.json": "1",
        "libs/shared/src/data.ts": reading("../../../apps/b/data.json"),
      }),
      between: edited({ "apps/b/data.json": "2" }),
    });

    expect(runs.recorded).toBe(`${EVERYTHING}apps/a apps/b libs/shared\n`);
  },
);

/** @hime5 msch.test.run.runs-again-after-failure */
const runsAgainAfterAFailure = Effect.gen(function* runsAgainAfterAFailure() {
  const runs = yield* runsOf({ script: RECORD_AND_FAIL });

  expect(runs).toStrictEqual({
    codes: [FAILED, FAILED],
    recorded: `${EVERYTHING}${EVERYTHING}`,
  });
});

/** @hime5 msch.test.run.last-listing */
const LAST_LISTING = 5;

const beforeLastListing = Effect.fn(function* beforeLastListing(root: string, change: Change) {
  const files = yield* RepositoryFiles;
  const context = yield* Effect.context<FixtureFiles | RepositoryFiles>();
  const listings = yield* Ref.make<readonly string[]>([]);
  const listing = Ref.updateAndGet(listings, Arr.append(root)).pipe(
    Effect.flatMap(({ length }) =>
      Effect.when(change(root), Effect.succeed(length === LAST_LISTING)),
    ),
    Effect.provide(context),
  );
  const gitOutput: RepositoryFiles["Service"]["gitOutput"] = (directory, args) => {
    const output = files.gitOutput(directory, args);
    if (Arr.contains(args, "--stage")) {
      return Effect.andThen(listing, output);
    }
    return output;
  };
  return { ...files, gitOutput };
});

const changedAtTheEnd = Effect.fn(function* changedAtTheEnd(script: string, change: Change) {
  const files = yield* RepositoryFiles;
  const root = yield* repository;
  const runs = files.join(root, "node_modules", ".runs");
  const watched = yield* beforeLastListing(root, change);
  const code = yield* runChanged(root, {
    command: ["node", "-e", script, runs],
    runtime: RUNTIME,
  }).pipe(Effect.provideService(RepositoryFiles, watched));
  const recorded = yield* files.readFile(runs);
  return { code, recorded: Option.getOrElse(recorded, () => "") };
});

/** @hime5 msch.test.run.refuses-a-late-edit */
const refusesAnEditOfAnotherWorkspaceAtTheEnd = Effect.gen(
  function* refusesAnEditOfAnotherWorkspaceAtTheEnd() {
    const run = yield* changedAtTheEnd(
      REWRITE_IN_EVERY_RUN,
      edited({ "apps/a/src/index.ts": "export const a = 2;\n" }),
    );

    expect(run).toStrictEqual({ code: FAILED, recorded: `${EVERYTHING}apps/b\n` });
  },
);

/** @hime5 msch.test.run.add-and-install */
const ADD_AND_INSTALL = `fs.mkdirSync("apps/c", { recursive: true }); fs.writeFileSync("apps/c/package.json", '{"name":"c"}'); fs.rmSync("${INSTALL_STATE_FILE}");`;

/** @hime5 msch.test.run.add-workspace-in-second-run */
const ADD_WORKSPACE_IN_SECOND_RUN = `${RECORD} ${PUT_BACK} if (paths.length > 0) { ${ADD_AND_INSTALL} }`;

/** @hime5 msch.test.run.refuses-an-added-workspace */
const refusesAWorkspaceThatWasAddedDuringAnInstall = Effect.gen(
  function* refusesAWorkspaceThatWasAddedDuringAnInstall() {
    const run = yield* changedAtTheEnd(
      ADD_WORKSPACE_IN_SECOND_RUN,
      edited({ [INSTALL_STATE_FILE]: "{}" }),
    );

    expect(run).toStrictEqual({ code: FAILED, recorded: `${EVERYTHING}apps/b\n` });
  },
);

/** @hime5 msch.test.run.services */
const services = Layer.mergeAll(fixtureLayer, nodeServicesLayer);

layer(services)("msch changed after an earlier pass", (it) => {
  it.effect("skips the command when nothing changed", () => skipsTheCommandWhenNothingChanged);

  it.effect(
    "leaves another mark at every run, so that Vite Task finds none of its stored passes again",
    () => leavesAnotherMarkAtEveryRun,
  );

  it.effect(
    "passes the workspace that changed and the workspaces that depend on it",
    () => passesTheChangedWorkspaceAndItsDependents,
  );

  it.effect(
    "passes the paths outside workspaces when one of them changes",
    () => passesTheRootPathsWhenAFileOutsideWorkspacesChanges,
  );

  it.effect(
    "skips a file that passed before it was added to git",
    () => skipsAFileThatPassedBeforeItWasAddedToGit,
  );

  it.effect(
    "passes the workspace whose file became executable",
    () => passesTheWorkspaceWhoseFileBecameExecutable,
  );

  it.effect(
    "passes the workspace whose link points elsewhere",
    () => passesTheWorkspaceWhoseLinkPointsElsewhere,
  );

  it.effect(
    "passes the workspaces that depend on a nested workspace",
    () => passesTheDependentsOfANestedWorkspace,
  );

  it.effect(
    "passes the workspaces that depend on the root package",
    () => passesTheDependentsOfTheRootPackage,
  );
});

layer(services)("msch changed after an install", (it) => {
  it.effect(
    "passes the workspace whose installed dependency changed",
    () => passesTheWorkspaceWhoseInstalledDependencyChanged,
  );

  it.effect(
    "passes the workspace whose indirect dependency changed",
    () => passesTheWorkspaceWhoseIndirectDependencyChanged,
  );

  it.effect(
    "passes a workspace that is not installed in every run",
    () => runsAWorkspaceThatIsNotInstalledEveryTime,
  );
});

layer(services)("msch changed for files read outside a workspace", (it) => {
  it.effect(
    "passes the workspace whose test reads a file of another workspace",
    () => passesTheWorkspaceWhoseTestReadsAnother,
  );

  it.effect(
    "passes the workspace whose test climbs to the repository in several steps",
    () => passesTheWorkspaceWhoseTestClimbs,
  );

  it.effect(
    "passes the workspace whose tests build their paths under one name",
    () => passesTheWorkspaceWhoseTestsShareAName,
  );

  it.effect(
    "passes the workspace whose test reads a file outside workspaces",
    () => passesTheWorkspaceWhoseTestReadsAFileOutsideWorkspaces,
  );

  it.effect(
    "passes the workspace whose test, but not whose source, names the repository",
    () => passesTheWorkspaceWhoseTestReadsTheRepository,
  );

  it.effect(
    "passes the workspaces that use a source that reads another workspace",
    () => passesTheWorkspacesThatUseASourceThatReadsAnother,
  );
});

layer(services)("msch changed for every workspace", (it) => {
  it.effect("runs everything on another runtime", () => runsEverythingOnAnotherRuntime);

  it.effect(
    "runs everything when a shared configuration file changes",
    () => runsEverythingWhenSharedConfigurationChanges,
  );

  it.effect(
    "runs everything when the Rust lockfile changes",
    () => runsEverythingWhenTheRustLockfileChanges,
  );

  it.effect(
    "runs everything when a workspace the root depends on changes",
    () => runsEverythingWhenAWorkspaceTheRootUsesChanges,
  );

  it.effect(
    "runs everything in every run where git lists no files",
    () => runsEverythingWhereGitListsNothing,
  );

  it.effect(
    "runs everything in every run while an install runs",
    () => runsEverythingWhileAnInstallRuns,
  );
});

layer(services)("msch changed while files change", (it) => {
  it.effect("runs an edited workspace again", () => runsAWorkspaceEditedDuringTheRunAgain);

  it.effect(
    "runs a workspace again that was edited and put back",
    () => runsAWorkspaceEditedAndPutBackDuringTheRunAgain,
  );

  it.effect(
    "runs a workspace that was removed once it is back",
    () => runsAWorkspaceRemovedDuringTheRunWhenItIsBack,
  );

  it.effect(
    "runs a workspace that was edited while the command ran on another one",
    () => runsAWorkspaceEditedWhileAnotherRan,
  );

  it.effect(
    "runs a workspace again whose packages changed during the run",
    () => runsAWorkspaceAgainWhosePackagesChangedDuringTheRun,
  );

  it.effect(
    "accepts a command that writes the same files in every run",
    () => acceptsACommandThatRewritesTheSameFiles,
  );

  it.effect("fails while files keep changing", () => failsWhileFilesKeepChanging);

  it.effect(
    "fails when another workspace is edited before the last look at the files",
    () => refusesAnEditOfAnotherWorkspaceAtTheEnd,
  );

  it.effect(
    "fails when a workspace was added while an install ran",
    () => refusesAWorkspaceThatWasAddedDuringAnInstall,
  );
});

layer(services)("msch changed after a failure", (it) => {
  it.effect("runs again after the command failed", () => runsAgainAfterAFailure);
});
