import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { patchProblems } from "./patches.ts";
import { recordsUnnamed } from "./records-unnamed.ts";

/** @hime5 msch.test.patches.unnamed */
const UNNAMED = `import { Effect } from "effect";

export const plain = Effect.fn(function* plain() {});
export const curried = Effect.fn({ kind: "server" })(function* curried() {});
`;

/** @hime5 msch.test.patches.named */
const NAMED = `import { Effect } from "effect";

export const named = Effect.fn("named")(function* () {});
export const quiet = Effect.fnUntraced(function* quiet() {});
`;

const findingsOf = Effect.fn(function* findingsOf(
  source: string,
  patched: string,
  recordsUnnamedSpans: boolean,
) {
  const files = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith({
    "pnpm-workspace.yaml": `packages:\n  - libs/*\n${patched}`,
    "libs/app/src/app.ts": source,
  });
  const problems = yield* patchProblems(root, recordsUnnamedSpans);
  return pipe(
    problems,
    Arr.map(({ rule, file, line }) => `${rule} ${files.relative(root, file)}:${String(line)}`),
  );
});

/** @hime5 msch.test.patches.reports-unpatched */
const reportsUnpatched = Effect.gen(function* reportsUnpatched() {
  const found = yield* findingsOf(UNNAMED, "", false);

  expect(found).toStrictEqual(["unpatched-effect libs/app/src/app.ts:3"]);
});

/** @hime5 msch.test.patches.accepts-patched */
const acceptsPatched = Effect.gen(function* acceptsPatched() {
  const found = yield* findingsOf(
    UNNAMED,
    'patchedDependencies:\n  "effect@^4.2.2": patches/effect.patch\n',
    false,
  );

  expect(found).toStrictEqual([]);
});

/** @hime5 msch.test.patches.accepts-recording-release */
const acceptsRecordingRelease = Effect.gen(function* acceptsRecordingRelease() {
  const found = yield* findingsOf(UNNAMED, "", true);

  expect(found).toStrictEqual([]);
});

/** @hime5 msch.test.patches.reads-the-installed-effect */
const readsTheInstalledEffect = Effect.gen(function* readsTheInstalledEffect() {
  const alone = yield* recordsUnnamed;
  const nested = yield* recordsUnnamed.pipe(Effect.withSpan("around"));

  expect([alone, nested]).toStrictEqual([true, true]);
});

/** @hime5 msch.test.patches.accepts-named */
const acceptsNamed = Effect.gen(function* acceptsNamed() {
  const found = yield* findingsOf(NAMED, "", false);

  expect(found).toStrictEqual([]);
});

/** @hime5 msch.test.patches.reports-exact-keys */
const reportsExactKeys = Effect.gen(function* reportsExactKeys() {
  const found = yield* findingsOf(
    NAMED,
    'patchedDependencies:\n  "@scope/pinned@1.2.3": patches/a.patch\n  "@scope/ranged@>=1.2.3 <2": patches/b.patch\n  whole: patches/c.patch\n',
    false,
  );

  expect(found).toStrictEqual(["exact-patch-key pnpm-workspace.yaml:4"]);
});

layer(fixtureLayer)("patchProblems", (it) => {
  it.effect("finds an unnamed Effect.fn when effect is not patched", () => reportsUnpatched);

  it.effect("accepts an unnamed Effect.fn when effect is patched", () => acceptsPatched);

  it.effect(
    "accepts an unnamed Effect.fn when the installed effect records it without a patch",
    () => acceptsRecordingRelease,
  );

  it.effect(
    "tells from the installed effect, patched here, whether it records an unnamed Effect.fn",
    () => readsTheInstalledEffect,
  );

  it.effect("accepts calls that have a name or no span", () => acceptsNamed);

  it.effect("finds a patch key that holds one version", () => reportsExactKeys);
});
