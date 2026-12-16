import { layer } from "@effect/vitest";
import { baseName } from "@r_masseater/quinvaro/path";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, String as Str, pipe } from "effect";
import { expect } from "vite-plus/test";

import { SELF_REPOSITORY } from "#/config/index.ts";

import { checkSameValues } from "./same-values.ts";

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
      - uses: ${SELF_REPOSITORY}/.github/shared-actions/setup@0123456789abcdef0123456789abcdef01234567
        with:
          cache: true
          toolchain: native
      - uses: ${SELF_REPOSITORY}/.github/shared-actions/verify@0123456789abcdef0123456789abcdef01234567
        with:
          shard: "0"
`;

const configWith = (options: string): string =>
  `import { repositoryConfig } from "@r_masseater/msch/config";\n\nexport default await repositoryConfig({\n  root: import.meta.dirname,\n${options}});\n`;

const locationsIn = Effect.fn("locationsIn")(function* locationsIn(
  checkouts: readonly Readonly<Record<string, string>>[],
) {
  const roots = yield* Effect.forEach(checkouts, gitRepositoryWith, { concurrency: 1 });
  const problems = yield* checkSameValues(roots);
  return pipe(
    problems,
    Arr.map(({ file, line, rule }) => `${rule} ${baseName(file)}:${line}`),
    (found) => Arr.sort(found, Str.Order),
  );
});

/** @hime5 msch.test.same-values.reports-inputs */
const reportsSameInputs = Effect.gen(function* reportsSameInputs() {
  const found = yield* locationsIn([
    { ".github/workflows/verify.yml": OWN_WORKFLOW },
    { ".github/workflows/verify.yml": PINNED_WORKFLOW },
  ]);

  expect(found).toStrictEqual(["same-input verify.yml:6"]);
});

/** @hime5 msch.test.same-values.reports-options */
const reportsSameOptions = Effect.gen(function* reportsSameOptions() {
  const found = yield* locationsIn([
    {
      "vite.config.ts": configWith(
        `  usage: { endpoint: "https://t.example" },\n  fallow: { production: true },\n`,
      ),
    },
    {
      "vite.config.ts": configWith(
        `  usage: { endpoint: "https://t.example" },\n  fallow: { production: false },\n`,
      ),
    },
  ]);

  expect(found).toStrictEqual(["same-option vite.config.ts:5"]);
});

/** @hime5 msch.test.same-values.accepts-one-call */
const acceptsLoneCalls = Effect.gen(function* acceptsLoneCalls() {
  const found = yield* locationsIn([
    { ".github/workflows/verify.yml": OWN_WORKFLOW },
    { "vite.config.ts": configWith(`  usage: { endpoint: "https://t.example" },\n`) },
  ]);

  expect(found).toStrictEqual([]);
});

layer(fixtureLayer)("same values", (it) => {
  it.effect(
    "reports an input that every call of a shared action passes with the same literal",
    () => reportsSameInputs,
  );

  it.effect(
    "reports a repositoryConfig option that every repository sets to the same literal",
    () => reportsSameOptions,
  );

  it.effect("accepts values that only one call or repository sets", () => acceptsLoneCalls);
});
