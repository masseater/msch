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

/** @hime5 msch.test.locked-closure-files.lock-file Name of the pnpm lockfile the fixture repositories hold. */
const LOCK_FILE = "pnpm-lock.yaml";

/** @hime5 msch.test.locked-closure-files.app-closure Where the closure of the app workspace is written. */
const APP_CLOSURE = "libs/app/node_modules/.cache/msch/locked-inputs.lock";

/** @hime5 msch.test.locked-closure-files.other-closure Where the closure of the second workspace is written. */
const OTHER_CLOSURE = "libs/other/node_modules/.cache/msch/locked-inputs.lock";

/** @hime5 msch.test.locked-closure-files.root-closure Where the closure of the root workspace is written. */
const ROOT_CLOSURE = "node_modules/.cache/msch/locked-inputs.lock";

interface Versions {
  readonly leaf: string;
  readonly right: string;
}

/** @hime5 msch.test.locked-closure-files.base Starting versions of the fixture lockfile before any package moves. */
const BASE: Versions = { leaf: "1.0.0", right: "1.0.0" };

/** @hime5 msch.test.locked-closure-files.leaf Placeholder in the fixture lockfile replaced by the indirect dependency's version. */
const LEAF = "{leaf}";

/** @hime5 msch.test.locked-closure-files.right Placeholder in the fixture lockfile replaced by the second workspace's dependency version. */
const RIGHT = "{right}";

/** @hime5 msch.test.locked-closure-files.closure-line Separator between packages in a written closure file. */
const CLOSURE_LINE = "\n";

/** @hime5 msch.test.locked-closure-files.missing Stand-in text for a closure file that was not written. */
const MISSING = "missing";

/** @hime5 msch.test.locked-closure-files.lockfile Fixture pnpm lockfile with an app, a second workspace and the root, with placeholders for the versions that move. */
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

const lockfileWith = ({ leaf, right }: Versions): string =>
  pipe(LOCKFILE, Str.replaceAll(LEAF, leaf), Str.replaceAll(RIGHT, right));

const closureOf = (leaf: string): string =>
  Arr.join(["deep@1.0.0", `leaf@${leaf}`, "left@1.0.0", "tester@1.0.0"], CLOSURE_LINE);

const closureIn = Effect.fn("closureIn")(function* closureIn(root: string, file: string) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(files.join(root, file));
  return Option.getOrElse(text, () => MISSING);
});

const relock = Effect.fn("relock")(function* relock(root: string, versions: Versions) {
  const fixtures = yield* FixtureFiles;
  const files = yield* RepositoryFiles;
  yield* fixtures.writeFile(files.join(root, LOCK_FILE), lockfileWith(versions));
});

/** @hime5 msch.test.locked-closure-files.writes-what-each-workspace-can-load Checks that each workspace gets a closure listing exactly the packages it can load. */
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

/** @hime5 msch.test.locked-closure-files.keeps-closure-when-another-moves Checks that a workspace's closure stays the same when only another workspace's dependency changes. */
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

/** @hime5 msch.test.locked-closure-files.changes-closure-when-indirect-moves Checks that a workspace's closure changes when a transitive dependency gets a new version. */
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

/** @hime5 msch.test.locked-closure-files.writes-again-when-gone Checks that a deleted closure file is written again. */
const writesAgainWhenAClosureIsGone = Effect.gen(function* writesAgainWhenAClosureIsGone() {
  const files = yield* RepositoryFiles;
  const root = yield* directoryWith({ [LOCK_FILE]: lockfileWith(BASE) });
  yield* writeLockedClosures(root);
  yield* files.removeFile(files.join(root, APP_CLOSURE));
  yield* writeLockedClosures(root);
  const closure = yield* closureIn(root, APP_CLOSURE);

  expect(closure).toBe(closureOf(BASE.leaf));
});

/** @hime5 msch.test.locked-closure-files.writes-nothing-without-lockfile Checks that a repository without a lockfile gets no closure file. */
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
