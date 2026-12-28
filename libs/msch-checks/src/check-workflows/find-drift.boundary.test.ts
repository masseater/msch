import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import {
  nodeRepositoryFiles,
  nodeServicesLayer,
} from "@r_masseater/repo-kit/node-repository-files";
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
import type { Scope } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import { GivenPinnedFiles } from "./pinned-catalog.ts";
import { CACHE_WORKFLOW_SOURCE, ACTIONS_REF, actionPath } from "./shared-actions.ts";
import { findCiDrift, syncCi } from "./sync-ci.ts";

/** @hime5 msch.test.find-drift.fixture-services */
type FixtureServices =
  | ChildProcessSpawner.ChildProcessSpawner
  | FileSystem.FileSystem
  | Path.Path
  | Scope.Scope;

/** @hime5 msch.test.find-drift.fixture-layer */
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

/** @hime5 msch.test.find-drift.other-ref */
const OTHER_REF = "1111111111111111111111111111111111111111";

/** @hime5 msch.test.find-drift.verify-use */
const VERIFY_USE = actionPath("verify");

/** @hime5 msch.test.find-drift.hand-written-workflow */
const HAND_WRITTEN = lines(
  "jobs:",
  "  verify:",
  "    steps:",
  "      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1",
  "      - uses: actions/cache@55cc8345863c7cc4c66a329aec7e433d2d1c52a9",
  "        with:",
  "          path: ~/.cache/vpa/tools",
  "      - run: vp run verify",
);

/** @hime5 msch.test.find-drift.two-refs-workflow */
const TWO_REFS = lines(
  "jobs:",
  "  a:",
  "    steps:",
  `      - uses: ${VERIFY_USE}@${ACTIONS_REF}`,
  "  b:",
  "    steps:",
  `      - uses: ${VERIFY_USE}@${OTHER_REF}`,
);

const relativeFiles = (
  root: string,
  drift: readonly { readonly file: string; readonly reason: string }[],
  reason: string,
): readonly string[] =>
  Arr.sort(
    pipe(
      drift,
      Arr.filter((found) => found.reason === reason),
      Arr.map(({ file }) => pipe(file, Str.slice(root.length))),
    ),
    Str.Order,
  );

/** @hime5 msch.test.find-drift.reports-ci-changes */
const reportsWhatVpaCiWouldChange = Effect.gen(function* reportsDrift() {
  const root = yield* directoryWith({ ".github/workflows/verify.yml": HAND_WRITTEN });
  const before = yield* findCiDrift(root);
  deepStrictEqual(relativeFiles(root, before, "setup"), [
    "/.github/workflows/cache.yml",
    "/.github/workflows/pr-title.yml",
    "/.github/workflows/verify-renovate.yml",
    "/.github/workflows/verify.yml",
  ]);
  yield* syncCi(root).pipe(Effect.orDie);
  const after = yield* findCiDrift(root);
  deepStrictEqual(after, []);
});

/** @hime5 msch.test.find-drift.reports-different-refs */
const reportsFilesPinnedToDifferentRefs = Effect.gen(function* reportsRefs() {
  const root = yield* directoryWith({
    ".github/workflows/cache.yml": CACHE_WORKFLOW_SOURCE,
    ".github/workflows/verify.yml": TWO_REFS,
  });
  const drift = yield* findCiDrift(root);
  deepStrictEqual(relativeFiles(root, drift, "ref"), [
    "/.github/workflows/cache.yml",
    "/.github/workflows/verify.yml",
  ]);
});

/** @hime5 msch.test.find-drift.reports-nothing-without-ci */
const reportsNothingWithoutCi = Effect.gen(function* reportsNothing() {
  const root = yield* directoryWith({ "README.md": "# none\n" });
  const drift = yield* findCiDrift(root);
  deepStrictEqual(drift, []);
});

/** @hime5 msch.test.find-drift.reports-nothing-without-vp */
const reportsNothingWhenNoJobRunsVp = Effect.gen(function* reportsNoVp() {
  const root = yield* directoryWith({
    ".github/workflows/hello.yml": lines(
      "jobs:",
      "  hello:",
      "    steps:",
      "      - run: echo hello",
    ),
  });
  const drift = yield* findCiDrift(root);
  deepStrictEqual(drift, []);
});

/** @hime5 msch.test.find-drift.reports-nothing-in-host */
const reportsNothingInTheHost = Effect.gen(function* reportsNothingInHost() {
  const root = yield* directoryWith({
    ".github/workflows/maintain-caches.yml": lines("on:", "  workflow_call:"),
    ".github/workflows/verify.yml": HAND_WRITTEN,
  });
  const drift = yield* findCiDrift(root);
  deepStrictEqual(drift, []);
  yield* syncCi(root).pipe(Effect.orDie);
  const after = yield* findCiDrift(root);
  deepStrictEqual(after, []);
});

layer(fixtureLayer)("msch ci drift", (it) => {
  it.effect("reports nothing in a repository without workflows", () => reportsNothingWithoutCi);

  it.effect("reports nothing when no job runs vp", () => reportsNothingWhenNoJobRunsVp);

  it.effect(
    "reports what msch ci would change and nothing after it ran",
    () => reportsWhatVpaCiWouldChange,
  );

  it.effect(
    "leaves the repository that hosts the shared actions alone",
    () => reportsNothingInTheHost,
  );

  it.effect(
    "reports files pinned to different refs of the shared actions",
    () => reportsFilesPinnedToDifferentRefs,
  );
});
