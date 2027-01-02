import { layer } from "@effect/vitest";
import { baseName } from "@r_masseater/quinvaro";
import {
  FixtureFiles,
  fixtureLayer,
  gitRepositoryWith,
} from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, String as Str, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkSameValues } from "./same-values.ts";
import { ACTIONS_REPOSITORY } from "./shared-actions.ts";

/** @hime5 msch.test.same-values.own-workflow */
const OWN_WORKFLOW = `on: push
jobs:
  verify:
    runs-on: ubuntu-latest
    steps:
      - uses: $/.github/shared-actions/setup
        with:
          cache: "true"
          toolchain: none
      - uses: $/.github/shared-actions/verify
        with:
          shard: \${{ matrix.shard }}
`;

/** @hime5 msch.test.same-values.pinned-workflow */
const PINNED_WORKFLOW = `on: push
jobs:
  verify:
    runs-on: ubuntu-latest
    steps:
      - uses: ${ACTIONS_REPOSITORY}/.github/shared-actions/setup@0123456789abcdef0123456789abcdef01234567
        with:
          cache: true
          toolchain: native
      - uses: ${ACTIONS_REPOSITORY}/.github/shared-actions/verify@0123456789abcdef0123456789abcdef01234567
        with:
          shard: "0"
`;

const configWith = (options: string): string =>
  `import { defineConfig } from "@r_masseater/msch";\n\nexport default defineConfig({\n${options}});\n`;

/** @hime5 msch.test.same-values.origin */
const ORIGIN = "https://github.com/example-org/tools.git";

const locationsIn = Effect.fn(function* locationsIn(
  checkouts: readonly Readonly<Record<string, string>>[],
) {
  const fixtures = yield* FixtureFiles;
  const roots = yield* Effect.forEach(checkouts, gitRepositoryWith, { concurrency: 1 });
  yield* Effect.forEach(roots, (root) => fixtures.setOrigin(root, ORIGIN), { concurrency: 1 });
  const problems = yield* checkSameValues(roots);
  return pipe(
    problems,
    Arr.map(({ file, line, rule }) => `${rule} ${baseName(file)}:${line}`),
    (found) => Arr.sort(found, Str.Order),
  );
});

/** @hime5 msch.test.same-values.local-workflow */
const LOCAL_WORKFLOW = `on: push
jobs:
  release:
    runs-on: ubuntu-latest
    steps:
      - uses: $/.github/shared-actions/setup
        with:
          cache: true
          toolchain: native
`;

/** @hime5 msch.test.same-values.reports-inputs */
const reportsSameInputs = Effect.gen(function* reportsSameInputs() {
  const found = yield* locationsIn([
    {
      ".github/workflows/release.yml": LOCAL_WORKFLOW,
      ".github/workflows/verify.yml": OWN_WORKFLOW,
    },
  ]);

  expect(found).toStrictEqual(["same-input release.yml:6"]);
});

/** @hime5 msch.test.same-values.accepts-other-repositories */
const acceptsCallsOfOtherRepositories = Effect.gen(function* acceptsCallsOfOtherRepositories() {
  const found = yield* locationsIn([
    { ".github/workflows/verify.yml": OWN_WORKFLOW },
    { ".github/workflows/verify.yml": LOCAL_WORKFLOW },
    { ".github/workflows/a.yml": PINNED_WORKFLOW, ".github/workflows/b.yml": PINNED_WORKFLOW },
  ]);

  expect(found).toStrictEqual([]);
});

/** @hime5 msch.test.same-values.reports-options */
const reportsSameOptions = Effect.gen(function* reportsSameOptions() {
  const found = yield* locationsIn([
    {
      "vite.config.ts": configWith(
        `  presets: { "usage-report": { endpoint: "https://t.example" } },\n  fallow: { production: true },\n`,
      ),
    },
    {
      "vite.config.ts": configWith(
        `  presets: { "usage-report": { endpoint: "https://t.example" } },\n  fallow: { production: false },\n`,
      ),
    },
  ]);

  expect(found).toStrictEqual(["same-option vite.config.ts:4"]);
});

/** @hime5 msch.test.same-values.accepts-owner-values */
const acceptsOwnerValues = Effect.gen(function* acceptsOwnerValues() {
  const config = configWith(
    `  presets: { "usage-report": { endpoint: "https://telemetry.Example-Org.dev" } },\n  y8: { extends: ["shared"] },\n`,
  );
  const found = yield* locationsIn([{ "vite.config.ts": config }, { "vite.config.ts": config }]);

  expect(found).toStrictEqual(["same-option vite.config.ts:5"]);
});

/** @hime5 msch.test.same-values.accepts-one-call */
const acceptsLoneCalls = Effect.gen(function* acceptsLoneCalls() {
  const found = yield* locationsIn([
    { ".github/workflows/verify.yml": OWN_WORKFLOW },
    {
      "vite.config.ts": configWith(
        `  presets: { "usage-report": { endpoint: "https://t.example" } },\n`,
      ),
    },
  ]);

  expect(found).toStrictEqual([]);
});

layer(fixtureLayer)("same values", (it) => {
  it.effect(
    "reports an input that every call of an action of the repository passes with the same literal",
    () => reportsSameInputs,
  );

  it.effect(
    "leaves out calls of an action of another repository and does not compare repositories",
    () => acceptsCallsOfOtherRepositories,
  );

  it.effect(
    "reports a defineConfig key that every repository sets to the same literal",
    () => reportsSameOptions,
  );

  it.effect(
    "leaves a value that names the owner in the repositories, because msch may not name them",
    () => acceptsOwnerValues,
  );

  it.effect("accepts values that only one call or repository sets", () => acceptsLoneCalls);
});
