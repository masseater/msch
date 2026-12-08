import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import {
  FixtureFiles,
  directoryWith,
  fixtureLayer,
} from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";
import { expect } from "vite-plus/test";

import { writeLockedClosures } from "./locked-closure-files.ts";

/**
 * Name of the pnpm lockfile the fixture repositories hold.
 * @hime5 msch.test.locked-closure-files.lock-file
 */
const LOCK_FILE = "pnpm-lock.yaml";

/**
 * Where the closure of the app workspace is written.
 * @hime5 msch.test.locked-closure-files.app-closure
 */
const APP_CLOSURE = "libs/app/node_modules/.cache/msch/locked-inputs.lock";

/**
 * Where the closure of the second workspace is written.
 * @hime5 msch.test.locked-closure-files.other-closure
 */
const OTHER_CLOSURE = "libs/other/node_modules/.cache/msch/locked-inputs.lock";

/**
 * Where the closure of the root workspace is written.
 * @hime5 msch.test.locked-closure-files.root-closure
 */
const ROOT_CLOSURE = "node_modules/.cache/msch/locked-inputs.lock";

/** Versions the fixture lockfile pins for the packages whose moves the tests check. */
interface Versions {
  readonly leaf: string;
  readonly right: string;
}

/**
 * Starting versions of the fixture lockfile before any package moves.
 * @hime5 msch.test.locked-closure-files.base
 */
const BASE: Versions = { leaf: "1.0.0", right: "1.0.0" };

/**
 * Placeholder in the fixture lockfile replaced by the indirect dependency's version.
 * @hime5 msch.test.locked-closure-files.leaf
 */
const LEAF = "{leaf}";

/**
 * Placeholder in the fixture lockfile replaced by the second workspace's dependency version.
 * @hime5 msch.test.locked-closure-files.right
 */
const RIGHT = "{right}";

/**
 * Separator between packages in a written closure file.
 * @hime5 msch.test.locked-closure-files.closure-line
 */
const CLOSURE_LINE = "\n";

/**
 * Stand-in text for a closure file that was not written.
 * @hime5 msch.test.locked-closure-files.missing
 */
const MISSING = "missing";

/**
 * Fixture pnpm lockfile with an app, a second workspace and the root, with placeholders for the
 * versions that move.
 * @hime5 msch.test.locked-closure-files.lockfile
 */
const LOCKFILE = `lockfileVersion: '9.0'

settings:
  autoInstallPeers: true
  excludeLinksFromLockfile: false

importers:

  .:
    devDependencies:
      tool:
        specifier: 1.0.0
        version: 1.0.0

  libs/app:
    dependencies:
      '@fixture/shared':
        specifier: workspace:*
        version: link:../shared
      left:
        specifier: 1.0.0
        version: 1.0.0
    devDependencies:
      tester:
        specifier: 1.0.0
        version: 1.0.0

  libs/other:
    dependencies:
      right:
        specifier: {right}
        version: {right}

  libs/shared:
    dependencies:
      deep:
        specifier: 1.0.0
        version: 1.0.0
    devDependencies:
      builder:
        specifier: 1.0.0
        version: 1.0.0

packages:

  builder@1.0.0:
    resolution: {integrity: sha512-builder}

  deep@1.0.0:
    resolution: {integrity: sha512-deep}

  leaf@{leaf}:
    resolution: {integrity: sha512-leaf}

  left@1.0.0:
    resolution: {integrity: sha512-left}

  right@{right}:
    resolution: {integrity: sha512-right}

  tester@1.0.0:
    resolution: {integrity: sha512-tester}

  tool@1.0.0:
    resolution: {integrity: sha512-tool}

snapshots:

  builder@1.0.0: {}

  deep@1.0.0: {}

  leaf@{leaf}: {}

  left@1.0.0:
    dependencies:
      leaf: {leaf}

  right@{right}: {}

  tester@1.0.0: {}

  tool@1.0.0: {}
`;

/** Fills the fixture lockfile with the given versions. */
const lockfileWith = ({ leaf, right }: Versions): string =>
  pipe(LOCKFILE, Str.replaceAll(LEAF, leaf), Str.replaceAll(RIGHT, right));

/** Expected closure of the app workspace for a version of its indirect dependency. */
const closureOf = (leaf: string): string =>
  Arr.join(["deep@1.0.0", `leaf@${leaf}`, "left@1.0.0", "tester@1.0.0"], CLOSURE_LINE);

/** Reads a written closure file, or the missing marker when it does not exist. */
const closureIn = Effect.fn("closureIn")(function* closureIn(root: string, file: string) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(files.join(root, file));
  return Option.getOrElse(text, () => MISSING);
});

/** Rewrites the fixture lockfile with new versions, as an install that moves packages would. */
const relock = Effect.fn("relock")(function* relock(root: string, versions: Versions) {
  const fixtures = yield* FixtureFiles;
  const files = yield* RepositoryFiles;
  yield* fixtures.writeFile(files.join(root, LOCK_FILE), lockfileWith(versions));
});

/**
 * Checks that each workspace gets a closure listing exactly the packages it can load.
 * @hime5 msch.test.locked-closure-files.writes-what-each-workspace-can-load
 */
const writesWhatEachWorkspaceCanLoad = Effect.gen(function* writesWhatEachWorkspaceCanLoad() {
  const root = yield* directoryWith({ [LOCK_FILE]: lockfileWith(BASE) });
  yield* writeLockedClosures(root);
  const app = yield* closureIn(root, APP_CLOSURE);
  const other = yield* closureIn(root, OTHER_CLOSURE);
  const workspace = yield* closureIn(root, ROOT_CLOSURE);

  expect(app).toBe(closureOf(BASE.leaf));
  expect(other).toBe("right@1.0.0");
  expect(workspace).toBe("tool@1.0.0");
});

/**
 * Checks that a workspace's closure stays the same when only another workspace's dependency
 * changes.
 * @hime5 msch.test.locked-closure-files.keeps-closure-when-another-moves
 */
const keepsTheClosureWhenAnotherWorkspaceMoves = Effect.gen(
  function* keepsTheClosureWhenAnotherWorkspaceMoves() {
    const root = yield* directoryWith({ [LOCK_FILE]: lockfileWith(BASE) });
    yield* writeLockedClosures(root);
    yield* relock(root, { ...BASE, right: "2.0.0" });
    yield* writeLockedClosures(root);
    const app = yield* closureIn(root, APP_CLOSURE);
    const other = yield* closureIn(root, OTHER_CLOSURE);

    expect(app).toBe(closureOf(BASE.leaf));
    expect(other).toBe("right@2.0.0");
  },
);

/**
 * Checks that a workspace's closure changes when a transitive dependency gets a new version.
 * @hime5 msch.test.locked-closure-files.changes-closure-when-indirect-moves
 */
const changesTheClosureWhenAnIndirectDependencyMoves = Effect.gen(
  function* changesTheClosureWhenAnIndirectDependencyMoves() {
    const root = yield* directoryWith({ [LOCK_FILE]: lockfileWith(BASE) });
    yield* writeLockedClosures(root);
    yield* relock(root, { ...BASE, leaf: "1.0.1" });
    yield* writeLockedClosures(root);
    const closure = yield* closureIn(root, APP_CLOSURE);

    expect(closure).toBe(closureOf("1.0.1"));
  },
);

/**
 * Checks that a deleted closure file is written again.
 * @hime5 msch.test.locked-closure-files.writes-again-when-gone
 */
const writesAgainWhenAClosureIsGone = Effect.gen(function* writesAgainWhenAClosureIsGone() {
  const files = yield* RepositoryFiles;
  const root = yield* directoryWith({ [LOCK_FILE]: lockfileWith(BASE) });
  yield* writeLockedClosures(root);
  yield* files.removeFile(files.join(root, APP_CLOSURE));
  yield* writeLockedClosures(root);
  const closure = yield* closureIn(root, APP_CLOSURE);

  expect(closure).toBe(closureOf(BASE.leaf));
});

/**
 * Checks that a repository without a lockfile gets no closure file.
 * @hime5 msch.test.locked-closure-files.writes-nothing-without-lockfile
 */
const writesNothingWithoutALockfile = Effect.gen(function* writesNothingWithoutALockfile() {
  const root = yield* directoryWith({ "package.json": "{}" });
  yield* writeLockedClosures(root);
  const closure = yield* closureIn(root, ROOT_CLOSURE);

  expect(closure).toBe(MISSING);
});

layer(fixtureLayer)("writeLockedClosures", (it) => {
  it.effect(
    "writes what each workspace can load next to that workspace",
    () => writesWhatEachWorkspaceCanLoad,
  );

  it.effect(
    "keeps the closure when only another workspace's dependency moves",
    () => keepsTheClosureWhenAnotherWorkspaceMoves,
  );

  it.effect(
    "changes the closure when an indirect dependency moves",
    () => changesTheClosureWhenAnIndirectDependencyMoves,
  );

  it.effect(
    "writes a closure again when its file is gone and the lockfile is the same",
    () => writesAgainWhenAClosureIsGone,
  );

  it.effect("writes nothing when there is no lockfile", () => writesNothingWithoutALockfile);
});
