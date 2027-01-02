import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import {
  FixtureFiles,
  directoryWith,
  fixtureLayer,
} from "@r_masseater/repo-kit/repository-fixtures";
import {
  Array as Arr,
  Effect,
  Equal,
  Option,
  Record as Rec,
  Ref,
  String as Str,
  pipe,
} from "effect";
import { expect } from "vite-plus/test";

import { writeLockedClosures } from "./locked-closure-files.ts";

/** @hime5 msch.test.locked-closure-files.wanted-lock-file */
const WANTED_LOCK_FILE = "pnpm-lock.yaml";

/** @hime5 msch.test.locked-closure-files.installed-lock-file */
const INSTALLED_LOCK_FILE = "node_modules/.pnpm/lock.yaml";

/** @hime5 msch.test.locked-closure-files.install-state-file */
const INSTALL_STATE_FILE = "node_modules/.pnpm-workspace-state-v1.json";

/** @hime5 msch.test.locked-closure-files.fingerprint-file */
const FINGERPRINT_FILE = "node_modules/.cache/msch/locked-inputs.fingerprint";

/** @hime5 msch.test.locked-closure-files.closure-file */
const CLOSURE_FILE = "node_modules/.cache/msch/locked-inputs.lock";

/** @hime5 msch.test.locked-closure-files.root */
const ROOT = ".";

/** @hime5 msch.test.locked-closure-files.app */
const APP = "libs/app";

/** @hime5 msch.test.locked-closure-files.other */
const OTHER = "libs/other";

/** @hime5 msch.test.locked-closure-files.shared */
const SHARED = "libs/shared";

/** @hime5 msch.test.locked-closure-files.workspaces */
const WORKSPACES = [ROOT, APP, OTHER, SHARED];

/** @hime5 msch.test.locked-closure-files.installed */
interface Installed {
  readonly deepIntegrity: string;
  readonly leftLeaf: string;
  readonly right: string;
  readonly testerLeaf: string;
}

/** @hime5 msch.test.locked-closure-files.base */
const BASE: Installed = {
  deepIntegrity: "sha512-deep",
  leftLeaf: "1.0.0",
  right: "1.0.0",
  testerLeaf: "2.0.0",
};

/** @hime5 msch.test.locked-closure-files.bare-manifest */
const BARE_MANIFEST = "{}";

/** @hime5 msch.test.locked-closure-files.closure-line */
const CLOSURE_LINE = "\n";

/** @hime5 msch.test.locked-closure-files.deep-package */
const DEEP_PACKAGE = "libs/shared/node_modules/deep";

/** @hime5 msch.test.locked-closure-files.other-manifest */
const OTHER_MANIFEST = "libs/other/package.json";

/** @hime5 msch.test.locked-closure-files.workspace-file */
const WORKSPACE_FILE = { "pnpm-workspace.yaml": "packages:\n  - libs/*\n" } as const;

/** @hime5 msch.test.locked-closure-files.installed-files */
const INSTALLED_FILES = {
  ...WORKSPACE_FILE,
  "package.json": BARE_MANIFEST,
  "node_modules/tool": "",
  "libs/app/package.json": BARE_MANIFEST,
  "libs/app/node_modules/@fixture/shared": "",
  "libs/app/node_modules/left": "",
  "libs/app/node_modules/tester": "",
  [OTHER_MANIFEST]: BARE_MANIFEST,
  "libs/other/node_modules/right": "",
  "libs/shared/package.json": BARE_MANIFEST,
  "libs/shared/node_modules/builder": "",
  [DEEP_PACKAGE]: "",
};

/** @hime5 msch.test.locked-closure-files.other-importer */
const OTHER_IMPORTER = `
  libs/other:
    dependencies:
      right:
        specifier: ^1.0.0
        version: `;

/** @hime5 msch.test.locked-closure-files.lockfile */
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
${OTHER_IMPORTER}{right}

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
    resolution: {integrity: {deep-integrity}}

  leaf@1.0.0:
    resolution: {integrity: sha512-leaf-1}

  leaf@1.0.1:
    resolution: {integrity: sha512-leaf-1-1}

  leaf@2.0.0:
    resolution: {integrity: sha512-leaf-2}

  left@1.0.0:
    resolution: {integrity: sha512-left}

  right@1.0.0:
    resolution: {integrity: sha512-right-1}

  right@2.0.0:
    resolution: {integrity: sha512-right-2}

  tester@1.0.0:
    resolution: {integrity: sha512-tester}

  tool@1.0.0:
    resolution: {integrity: sha512-tool}

snapshots:

  builder@1.0.0: {}

  deep@1.0.0: {}

  leaf@1.0.0: {}

  leaf@1.0.1: {}

  leaf@2.0.0: {}

  left@1.0.0:
    dependencies:
      leaf: {left-leaf}

  right@1.0.0: {}

  right@2.0.0: {}

  tester@1.0.0:
    dependencies:
      leaf: {tester-leaf}

  tool@1.0.0: {}
`;

const lockfileWith = ({ deepIntegrity, leftLeaf, right, testerLeaf }: Installed): string =>
  pipe(
    LOCKFILE,
    Str.replaceAll("{deep-integrity}", deepIntegrity),
    Str.replaceAll("{left-leaf}", leftLeaf),
    Str.replaceAll("{right}", right),
    Str.replaceAll("{tester-leaf}", testerLeaf),
  );

const closureFileOf = (workspace: string): string => `${workspace}/${CLOSURE_FILE}`;

const writeIn = Effect.fn(function* writeIn(root: string, file: string, text: string) {
  const fixtures = yield* FixtureFiles;
  const files = yield* RepositoryFiles;
  yield* fixtures.writeFile(files.join(root, file), text);
});

const removeIn = Effect.fn(function* removeIn(root: string, file: string) {
  const files = yield* RepositoryFiles;
  yield* files.removeFile(files.join(root, file));
});

const closureIn = Effect.fn(function* closureIn(root: string, workspace: string) {
  const files = yield* RepositoryFiles;
  return yield* files.readFile(files.join(root, closureFileOf(workspace)));
});

const closuresIn = Effect.fn(function* closuresIn(root: string) {
  const closures = yield* Effect.forEach(WORKSPACES, (workspace) => closureIn(root, workspace), {
    concurrency: 1,
  });
  return Rec.fromEntries(Arr.zip(WORKSPACES, closures));
});

type Closures = Readonly<Effect.Success<ReturnType<typeof closuresIn>>>;

const movedBetween = (before: Closures, after: Closures): readonly string[] =>
  pipe(
    WORKSPACES,
    Arr.filter((workspace) => !Equal.equals(after[workspace], before[workspace])),
  );

const writtenAgain = Effect.fn(function* writtenAgain(root: string) {
  const digests = yield* writeLockedClosures(root);
  return { digests, closures: yield* closuresIn(root) };
});

const installed = Effect.fn(function* installed(packages: Installed) {
  const root = yield* directoryWith({
    ...INSTALLED_FILES,
    [INSTALLED_LOCK_FILE]: lockfileWith(packages),
    [INSTALL_STATE_FILE]: BARE_MANIFEST,
  });
  yield* writeLockedClosures(root);
  return { root, before: yield* closuresIn(root) };
});

const idsIn = (closure: Option.Option<string>): readonly string[] =>
  pipe(
    Option.toArray(closure),
    Arr.flatMap(Str.split(CLOSURE_LINE)),
    Arr.map((line) => {
      const [, id = line] = Str.split(line, '"');
      return id;
    }),
  );

/** @hime5 msch.test.locked-closure-files.writes-what-each-workspace-can-load */
const writesWhatEachWorkspaceCanLoad = Effect.gen(function* writesWhatEachWorkspaceCanLoad() {
  const { before } = yield* installed(BASE);

  expect(pipe(before, Rec.map(idsIn))).toStrictEqual({
    [ROOT]: ["tool@1.0.0", "workspace:."],
    [APP]: [
      "deep@1.0.0",
      "leaf@1.0.0",
      "leaf@2.0.0",
      "left@1.0.0",
      "linked:libs/shared",
      "tester@1.0.0",
      "workspace:libs/app",
    ],
    [OTHER]: ["right@1.0.0", "workspace:libs/other"],
    [SHARED]: ["builder@1.0.0", "deep@1.0.0", "workspace:libs/shared"],
  });
});

/** @hime5 msch.test.locked-closure-files.describes-what-is-installed */
const describesWhatIsInstalled = Effect.gen(function* describesWhatIsInstalled() {
  const { root, before } = yield* installed(BASE);
  yield* writeIn(root, WANTED_LOCK_FILE, lockfileWith({ ...BASE, leftLeaf: "1.0.1" }));
  yield* writeLockedClosures(root);
  const after = yield* closuresIn(root);

  expect(after).toStrictEqual(before);
});

const changedBy = Effect.fn(function* changedBy(packages: Partial<Installed>) {
  const { root, before } = yield* installed(BASE);
  yield* writeIn(root, INSTALLED_LOCK_FILE, lockfileWith({ ...BASE, ...packages }));
  const { closures } = yield* writtenAgain(root);
  return movedBetween(before, closures);
});

/** @hime5 msch.test.locked-closure-files.follows-the-workspace-that-moves */
const followsTheWorkspaceThatMoves = Effect.gen(function* followsTheWorkspaceThatMoves() {
  const changed = yield* changedBy({ right: "2.0.0" });

  expect(changed).toStrictEqual([OTHER]);
});

/** @hime5 msch.test.locked-closure-files.follows-an-indirect-dependency */
const followsAnIndirectDependency = Effect.gen(function* followsAnIndirectDependency() {
  const changed = yield* changedBy({ leftLeaf: "1.0.1" });

  expect(changed).toStrictEqual([APP]);
});

/** @hime5 msch.test.locked-closure-files.follows-a-version-it-already-had */
const followsAVersionItAlreadyHad = Effect.gen(function* followsAVersionItAlreadyHad() {
  const changed = yield* changedBy({ leftLeaf: "2.0.0", testerLeaf: "1.0.0" });

  expect(changed).toStrictEqual([APP]);
});

/** @hime5 msch.test.locked-closure-files.follows-other-contents */
const followsOtherContentsOfTheSameVersion = Effect.gen(
  function* followsOtherContentsOfTheSameVersion() {
    const changed = yield* changedBy({ deepIntegrity: "sha512-packed-again" });

    expect(changed).toStrictEqual([APP, SHARED]);
  },
);

/** @hime5 msch.test.locked-closure-files.writes-again-when-gone */
const writesAgainWhenAClosureIsGone = Effect.gen(function* writesAgainWhenAClosureIsGone() {
  const { root, before } = yield* installed(BASE);
  yield* removeIn(root, closureFileOf(APP));
  yield* writeLockedClosures(root);
  const after = yield* closuresIn(root);

  expect(after).toStrictEqual(before);
});

/** @hime5 msch.test.locked-closure-files.writes-again-when-overwritten */
const writesAgainOverAnOlderOne = Effect.gen(function* writesAgainOverAnOlderOne() {
  const { root, before } = yield* installed(BASE);
  yield* writeIn(root, closureFileOf(APP), "written by a process that read an older lockfile");
  yield* writeLockedClosures(root);
  const after = yield* closuresIn(root);

  expect(after).toStrictEqual(before);
});

/** @hime5 msch.test.locked-closure-files.leaves-none-when-gone */
const leavesNoneWhenNothingIsInstalled = Effect.gen(function* leavesNoneWhenNothingIsInstalled() {
  const root = yield* directoryWith({
    ...WORKSPACE_FILE,
    "libs/app/package.json": BARE_MANIFEST,
    [closureFileOf(APP)]: "written before node_modules was removed at the root",
  });
  const { digests, closures } = yield* writtenAgain(root);

  expect([digests, Rec.getSomes(closures)]).toStrictEqual([Option.none(), {}]);
});

/** @hime5 msch.test.locked-closure-files.leaves-none-for-a-removed-workspace */
const leavesNoneForARemovedWorkspace = Effect.gen(function* leavesNoneForARemovedWorkspace() {
  const { root } = yield* installed(BASE);
  const lockfile = Str.replace(`${OTHER_IMPORTER}${BASE.right}\n`, "")(lockfileWith(BASE));
  yield* writeIn(root, INSTALLED_LOCK_FILE, lockfile);
  yield* removeIn(root, OTHER_MANIFEST);
  const { closures } = yield* writtenAgain(root);

  expect(Rec.keys(Rec.getSomes(closures))).toStrictEqual([ROOT, APP, SHARED]);
});

const neverRepeatsAfter = Effect.fn(function* neverRepeatsAfter<Services>(
  change: (root: string) => Effect.Effect<void, never, Services>,
) {
  const { root, before } = yield* installed(BASE);
  yield* change(root);
  const first = yield* writtenAgain(root);
  const second = yield* writtenAgain(root);
  const states = [before, first.closures, second.closures];
  const repeating = pipe(
    WORKSPACES,
    Arr.filter((workspace) => {
      const texts = pipe(
        states,
        Arr.flatMap((closures) =>
          pipe(closures, Rec.get(workspace), Option.flatten, Option.toArray),
        ),
      );
      return Arr.dedupe(texts).length < states.length;
    }),
  );

  expect([first.digests, second.digests]).toStrictEqual([Option.none(), Option.none()]);
  expect(repeating).toStrictEqual([]);
});

/** @hime5 msch.test.locked-closure-files.follows-every-install */
const followsEveryInstall = Effect.gen(function* followsEveryInstall() {
  const { root, before } = yield* installed(BASE);
  yield* Effect.forEach([DEEP_PACKAGE, closureFileOf(SHARED)], (file) => removeIn(root, file), {
    concurrency: 1,
    discard: true,
  });
  const missing = yield* writtenAgain(root);
  const same = yield* writtenAgain(root);
  yield* writeIn(root, INSTALLED_LOCK_FILE, lockfileWith({ ...BASE, right: "2.0.0" }));
  const moved = yield* writtenAgain(root);

  expect(pipe(missing.digests, Option.map(Rec.keys))).toStrictEqual(Option.some([ROOT, OTHER]));
  expect(movedBetween(before, missing.closures)).toStrictEqual([APP, SHARED]);
  expect(movedBetween(missing.closures, same.closures)).toStrictEqual([]);
  expect(movedBetween(same.closures, moved.closures)).toStrictEqual([APP, OTHER, SHARED]);
});

/** @hime5 msch.test.locked-closure-files.follows-a-package-put-back */
const followsAPackageThatIsPutBack = Effect.gen(function* followsAPackageThatIsPutBack() {
  const { root, before } = yield* installed(BASE);
  yield* removeIn(root, DEEP_PACKAGE);
  yield* removeIn(root, closureFileOf(SHARED));
  const missing = yield* writtenAgain(root);
  yield* writeIn(root, DEEP_PACKAGE, "");
  const back = yield* writtenAgain(root);

  expect(movedBetween(before, missing.closures)).toStrictEqual([APP, SHARED]);
  expect(back.closures).toStrictEqual(before);
});

/** @hime5 msch.test.locked-closure-files.second-look */
const SECOND_LOOK = 2;

const installingBeforeTheSecondLook = Effect.fn(function* installingBeforeTheSecondLook(
  root: string,
  lockfile: string,
) {
  const files = yield* RepositoryFiles;
  const fixtures = yield* FixtureFiles;
  const looks = yield* Ref.make<readonly string[]>([]);
  const install = fixtures.writeFile(files.join(root, INSTALLED_LOCK_FILE), lockfile);
  const hashFile: RepositoryFiles["Service"]["hashFile"] = (file) =>
    Ref.updateAndGet(looks, Arr.append(file)).pipe(
      Effect.flatMap(({ length }) => Effect.when(install, Effect.succeed(length === SECOND_LOOK))),
      Effect.andThen(() => files.hashFile(file)),
    );
  return { ...files, hashFile };
});

/** @hime5 msch.test.locked-closure-files.follows-an-install-between-two-looks */
const followsAnInstallThatEndsMeanwhile = Effect.gen(function* followsAnInstallThatEndsMeanwhile() {
  const { root, before } = yield* installed(BASE);
  yield* removeIn(root, FINGERPRINT_FILE);
  const lockfile = lockfileWith({ ...BASE, right: "2.0.0" });
  const files = yield* installingBeforeTheSecondLook(root, lockfile);
  yield* writeLockedClosures(root).pipe(Effect.provideService(RepositoryFiles, files));
  const during = yield* closuresIn(root);

  expect(movedBetween(before, during)).toStrictEqual([OTHER]);
});

/** @hime5 msch.test.locked-closure-files.returns-the-digests */
const returnsTheDigestOfEachFile = Effect.gen(function* returnsTheDigestOfEachFile() {
  const files = yield* RepositoryFiles;
  const { root, before } = yield* installed(BASE);
  const digests = yield* writeLockedClosures(root);
  const hashes = yield* Effect.all(
    pipe(
      Rec.getSomes(before),
      Rec.map((text) => files.hash(text)),
    ),
    { concurrency: 1 },
  );

  expect(digests).toStrictEqual(Option.some(hashes));
});

/** @hime5 msch.test.locked-closure-files.writes-nothing-without-an-install */
const writesNothingWithoutAnInstall = Effect.gen(function* writesNothingWithoutAnInstall() {
  const files = yield* RepositoryFiles;
  const root = yield* directoryWith({ [WANTED_LOCK_FILE]: lockfileWith(BASE) });
  yield* writeLockedClosures(root);
  const isCreated = yield* files.exists(files.join(root, "node_modules"));

  expect(isCreated).toBe(false);
});

layer(fixtureLayer)("writeLockedClosures", (it) => {
  it.effect(
    "writes what each workspace can load next to that workspace",
    () => writesWhatEachWorkspaceCanLoad,
  );

  it.effect(
    "describes what is installed while pnpm-lock.yaml already asks for more",
    () => describesWhatIsInstalled,
  );

  it.effect(
    "changes only the closure of the workspace whose dependency moves",
    () => followsTheWorkspaceThatMoves,
  );

  it.effect(
    "changes the closure when an indirect dependency moves",
    () => followsAnIndirectDependency,
  );

  it.effect(
    "changes the closure when a package moves to a version the workspace already had",
    () => followsAVersionItAlreadyHad,
  );

  it.effect(
    "changes the closure when a package of the same version has other contents",
    () => followsOtherContentsOfTheSameVersion,
  );

  it.effect("returns the digest of each closure file", () => returnsTheDigestOfEachFile);
});

layer(fixtureLayer)("writeLockedClosures over files that are not its own", (it) => {
  it.effect("writes a closure again when its file is gone", () => writesAgainWhenAClosureIsGone);

  it.effect("writes a closure again over an older one", () => writesAgainOverAnOlderOne);

  it.effect(
    "describes the packages of an install that ends while it reads them",
    () => followsAnInstallThatEndsMeanwhile,
  );
});

layer(fixtureLayer)("writeLockedClosures without a finished install", (it) => {
  it.effect("writes a text of its own on every call while an install runs or was stopped", () =>
    neverRepeatsAfter((root) => removeIn(root, INSTALL_STATE_FILE)),
  );

  it.effect("writes a text of its own on every call when the first install was stopped", () =>
    neverRepeatsAfter((root) => removeIn(root, INSTALLED_LOCK_FILE)),
  );

  it.effect("writes a text of its own on every call when the lockfile cannot be read", () =>
    neverRepeatsAfter((root) => writeIn(root, INSTALLED_LOCK_FILE, "importers: [")),
  );
});

layer(fixtureLayer)("writeLockedClosures where packages are missing", (it) => {
  it.effect(
    "follows every install in a workspace without its packages and in one that links it",
    () => followsEveryInstall,
  );

  it.effect(
    "describes a package that comes back without an install",
    () => followsAPackageThatIsPutBack,
  );

  it.effect(
    "leaves no closure when nothing is installed any more",
    () => leavesNoneWhenNothingIsInstalled,
  );

  it.effect("leaves no closure for a workspace that is gone", () => leavesNoneForARemovedWorkspace);

  it.effect("writes nothing where nothing was installed", () => writesNothingWithoutAnInstall);
});
