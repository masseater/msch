import { layer } from "@effect/vitest";
import { assertTrue, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import {
  nodeRepositoryFiles,
  nodeServicesLayer,
} from "@r_masseater/repo-kit/node-repository-files";
import type { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import {
  Array as Arr,
  Effect,
  FileSystem,
  Layer,
  Option,
  Path,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";
import type { Scope, Stdio } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import { GivenPinnedFiles } from "./pinned-catalog.ts";
import { rewriteDocument } from "./rewrite-document.ts";
import {
  SETUP_ACTION,
  ACTIONS_REF,
  DEFAULT_BRANCH_ONLY,
  actionPath,
  workflowPath,
} from "./shared-actions.ts";
import { findCiDrift, syncCi } from "./sync-ci.ts";

/** @hime5 msch.test.shared-copies.fixture-services */
type FixtureServices =
  | ChildProcessSpawner.ChildProcessSpawner
  | FileSystem.FileSystem
  | Path.Path
  | Scope.Scope;

/** @hime5 msch.test.shared-copies.fixture-layer */
const fixtureLayer = Layer.mergeAll(
  Layer.provideMerge(nodeRepositoryFiles, nodeServicesLayer),
  Layer.succeed(GivenPinnedFiles, Option.some([])),
);

const writeFiles = (
  root: string,
  files: Readonly<Record<string, string>>,
): Effect.Effect<void, never, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* write() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    yield* pipe(
      Rec.toEntries(files),
      (items) =>
        Effect.forEach(
          items,
          ([file, source]) => {
            const target = path.join(root, file);
            return fs
              .makeDirectory(path.dirname(target), { recursive: true })
              .pipe(Effect.andThen(fs.writeFileString(target, source)));
          },
          { concurrency: 1 },
        ),
      Effect.orDie,
    );
  });

const directoryWith = (
  files: Readonly<Record<string, string>>,
): Effect.Effect<string, never, FixtureServices> =>
  Effect.gen(function* directory() {
    const fs = yield* FileSystem.FileSystem;
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "msch-ci-" }).pipe(Effect.orDie);
    yield* writeFiles(root, files);
    yield* spawner
      .exitCode(ChildProcess.make("git", ["init", "-q"], { cwd: root }))
      .pipe(Effect.orDie);
    return root;
  });

const lines = (...rows: readonly string[]): string => `${Arr.join(rows, "\n")}\n`;

/** @hime5 msch.test.shared-copies.setup-reference */
const SETUP = `${SETUP_ACTION}@${ACTIONS_REF}`;

/** @hime5 msch.test.shared-copies.old-ref */
const OLD_REF = "9d0fe8a13d313a1110407250085e8ddb0d7e3e13";

/** @hime5 msch.test.shared-copies.no-local-setups */
const NONE: ReadonlySet<string> = new Set();

/** @hime5 msch.test.shared-copies.cache-workflow */
const CACHE_WORKFLOW = lines(
  "name: cache",
  "on:",
  "  schedule:",
  '    - cron: "47 * * * *"',
  "jobs:",
  "  cache:",
  "    runs-on: ubuntu-latest",
  "    steps:",
  `      - uses: ${actionPath("setup")}@${OLD_REF}`,
  "  finished:",
  "    needs: [cache]",
  "    if: always()",
  `    uses: ${workflowPath("finished.yml")}@${OLD_REF}`,
);

/** @hime5 msch.test.shared-copies.plain-jobs */
const JOBS = lines(
  "jobs:",
  "  bare:",
  "    steps:",
  "      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1",
  "      - run: vp run build",
);

/** @hime5 msch.test.shared-copies.repository */
interface Repository {
  readonly root: string;
  readonly read: (file: string) => Effect.Effect<string, never, FileSystem.FileSystem>;
}

const repositoryWith = (
  files: Readonly<Record<string, string>>,
): Effect.Effect<Repository, never, FixtureServices | RepositoryFiles | Stdio.Stdio> =>
  Effect.gen(function* inRepository() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* directoryWith(files);
    yield* syncCi(root).pipe(Effect.orDie);
    const read = (file: string): Effect.Effect<string, never, FileSystem.FileSystem> =>
      fs.readFileString(path.join(root, file)).pipe(Effect.orDie);
    return { root, read };
  });

/** @hime5 msch.test.shared-copies.token-inputs */
const TOKEN_INPUTS = lines(
  "jobs:",
  "  verify:",
  "    steps:",
  `      - uses: ${actionPath("autofix")}@${OLD_REF}`,
  "        with:",
  `          github-token: \${{ github.token }}`,
  "          task: ci",
  `      - uses: ${actionPath("pr-changed")}@${OLD_REF}`,
  "        with:",
  `          github-token: \${{ github.token }}`,
  "      - run: echo done",
  `      - uses: ${actionPath("latest-verified")}@${OLD_REF}`,
  "        with:",
  `          github-token: \${{ github.token }}`,
);

const dropsTheTokenInput = (): void => {
  const { source } = rewriteDocument({ source: TOKEN_INPUTS, localSetups: NONE });
  deepStrictEqual(
    source,
    lines(
      "jobs:",
      "  verify:",
      "    steps:",
      `      - uses: ${actionPath("autofix")}@${ACTIONS_REF}`,
      "        with:",
      "          task: ci",
      `      - uses: ${actionPath("pr-changed")}@${ACTIONS_REF}`,
      "      - run: echo done",
      `      - uses: ${actionPath("latest-verified")}@${ACTIONS_REF}`,
    ),
  );
};

/** @hime5 msch.test.shared-copies.keeps-finish-job */
const keepsOneFinishedJob = Effect.gen(function* keepsOneFinishedJob() {
  const { root, read } = yield* repositoryWith({
    ".github/workflows/cache.yml": CACHE_WORKFLOW,
    ".github/workflows/verify.yml": JOBS,
  });
  const cache = yield* read(".github/workflows/cache.yml");
  strictEqual(
    cache,
    lines(
      "name: cache",
      "on:",
      "  schedule:",
      '    - cron: "47 * * * *"',
      "jobs:",
      "  cache:",
      "    runs-on: ubuntu-latest",
      "    steps:",
      `      - uses: ${SETUP}`,
      "",
      "  caches:",
      "    needs: [cache]",
      `    if: always() && ${DEFAULT_BRANCH_ONLY}`,
      "    permissions:",
      "      actions: write",
      "      contents: read",
      `    uses: ${workflowPath("maintain-caches.yml")}@${ACTIONS_REF}`,
      "    secrets:",
      `      TAKUMI_GUARD_TOKEN: \${{ secrets.TAKUMI_GUARD_TOKEN }}`,
      "",
      "  finished:",
      "    needs: [cache, caches]",
      "    if: always()",
      "    permissions:",
      "      actions: read",
      "      contents: read",
      `    uses: ${workflowPath("finished.yml")}@${ACTIONS_REF}`,
    ),
  );
  const drift = yield* findCiDrift(root);
  deepStrictEqual(drift, []);
});

/** @hime5 msch.test.shared-copies.native-wrapper */
const NATIVE_WRAPPER = lines(
  "inputs:",
  "  native:",
  "    required: true",
  "    description: apt",
  "runs:",
  "  using: composite",
  "  steps:",
  `    - uses: ${actionPath("setup")}@${OLD_REF}`,
  "      with:",
  '        cache: "true"',
  '        save: "false"',
  '        session-path: "true"',
);

/** @hime5 msch.test.shared-copies.native-verify */
const NATIVE_VERIFY = lines(
  "name: verify",
  "jobs:",
  "  verify:",
  "    steps:",
  "      - uses: $/.github/actions/setup",
  "        with:",
  '          native: "true"',
  '          sccache: "true"',
  "      - run: vp run ci",
  "      - if: always()",
  "        uses: $/.github/actions/telemetry-files",
);

/** @hime5 msch.test.shared-copies.old-publish */
const OLD_PUBLISH = lines(
  "name: publish",
  "jobs:",
  "  plan:",
  "    steps:",
  "      - uses: $/.github/actions/setup",
  "        with:",
  '          native: "false"',
  "      - run: vp exec msch publish plan",
);

/** @hime5 msch.test.shared-copies.old-release */
const OLD_RELEASE = lines(
  "name: release",
  "jobs:",
  "  dispatch:",
  "    steps:",
  "      - uses: $/.github/actions/setup",
  "      - run: vp exec msch publish dispatch main",
  "      - run: vp exec msch publish propose main",
);

const assertReleaseSynced = (release: string): void => {
  assertTrue(Str.includes(`uses: ${workflowPath("release.yml")}@${ACTIONS_REF}`)(release));
  assertTrue(Str.includes("actions: write")(release));
  assertTrue(!Str.includes("msch publish dispatch")(release));
};

/** @hime5 msch.test.shared-copies.moves-copies */
const movesTheCopiesToTheSharedOnes = Effect.gen(function* movesTheCopies() {
  const { read } = yield* repositoryWith({
    ".github/actions/setup/action.yml": NATIVE_WRAPPER,
    ".github/actions/setup/linux-packages.txt": "ffmpeg\n",
    ".github/workflows/verify.yml": NATIVE_VERIFY,
    ".github/workflows/publish.yml": OLD_PUBLISH,
    ".github/workflows/release.yml": OLD_RELEASE,
  });
  const verify = yield* read(".github/workflows/verify.yml");
  const publish = yield* read(".github/workflows/publish.yml");
  const release = yield* read(".github/workflows/release.yml");
  const packages = yield* read(".github/linux-packages.txt");
  deepStrictEqual(
    verify,
    lines(
      "name: verify",
      "jobs:",
      "  verify:",
      "    steps:",
      `      - uses: ${SETUP}`,
      "        with:",
      '          cache: "true"',
      '          toolchain: "none"',
      "      - run: vp run ci",
      "      - if: always()",
      `        uses: ${actionPath("telemetry-files")}@${ACTIONS_REF}`,
    ),
  );
  assertTrue(Str.includes(`uses: ${workflowPath("publish.yml")}@${ACTIONS_REF}`)(publish));
  assertReleaseSynced(release);
  strictEqual(packages, "ffmpeg\n");
});

layer(fixtureLayer)("msch ci moves the copies to the shared CI", (it) => {
  it.effect("drops the github-token input that the shared actions no longer take", () =>
    Effect.sync(dropsTheTokenInput),
  );

  it.effect(
    "keeps one call of the finished workflow after every other job",
    () => keepsOneFinishedJob,
  );

  it.effect(
    "moves the copies of setup, telemetry-files and publish to the shared ones",
    () => movesTheCopiesToTheSharedOnes,
  );
});
