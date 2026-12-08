import { Array as Arr, String as Str, pipe } from "effect";
import { expect, it } from "vite-plus/test";

import type { TextFile } from "./caller-texts.ts";
import { exportProblems } from "./export-callers.ts";

/**
 * Fixture package whose exports include a stylesheet, a jsx runtime, a test helper and a
 * conditional entry, so each way of calling a subpath can be tried.
 * @hime5 msch.test.export-callers.kit
 */
const KIT = {
  directory: "libs/kit",
  manifest: {
    name: "@fixture/kit",
    private: true,
    exports: {
      "./styles.css": "./src/styles.css",
      "./effect-ui/jsx-runtime": "./src/jsx-runtime.ts",
      "./testing": "./src/testing.ts",
      "./heading": { types: "./src/heading.d.ts", default: "./src/heading.tsx" },
    },
  },
};

/** Joins path segments with slashes, standing in for the platform path joiner. */
const JOIN = Arr.join("/");

/**
 * Lists, sorted, the export subpaths of the fixture package that nothing in a given corpus calls.
 */
const uncalled = (corpus: readonly TextFile[]): readonly string[] =>
  Arr.sort(
    pipe(
      exportProblems({ root: "/repo", join: JOIN, corpus, owner: KIT }),
      Arr.map(({ message }) => pipe(message, Str.split(" is "), Arr.headNonEmpty)),
    ),
    Str.Order,
  );

it("reports every subpath when nothing outside the package names it", () => {
  expect(
    uncalled([{ file: "libs/kit/src/testing.test.ts", text: 'import "@fixture/kit/testing";' }]),
  ).toStrictEqual([
    "@fixture/kit/effect-ui/jsx-runtime",
    "@fixture/kit/heading",
    "@fixture/kit/styles.css",
    "@fixture/kit/testing",
  ]);
});

it("counts an import that a bundler query such as ?url follows", () => {
  expect(
    uncalled([
      { file: "apps/site/src/head.ts", text: 'import css from "@fixture/kit/styles.css?url";' },
    ]),
  ).not.toContain("@fixture/kit/styles.css");
});

it("counts a jsx runtime whose base a tsconfig names as jsxImportSource", () => {
  expect(
    uncalled([
      {
        file: "apps/site/tsconfig.json",
        text: '{ "compilerOptions": { "jsxImportSource": "@fixture/kit/effect-ui" } }',
      },
    ]),
  ).not.toContain("@fixture/kit/effect-ui/jsx-runtime");
});

it("does not count a base that a tsconfig names for something other than jsx", () => {
  expect(
    uncalled([
      { file: "apps/site/tsconfig.json", text: '{ "types": ["@fixture/kit/effect-ui"] }' },
    ]),
  ).toContain("@fixture/kit/effect-ui/jsx-runtime");
});

it("counts the tests of another package, which use a test helper the way code does", () => {
  expect(
    uncalled([
      {
        file: "apps/site/src/db.test.support.ts",
        text: 'import { makeD1 } from "@fixture/kit/testing";',
      },
    ]),
  ).not.toContain("@fixture/kit/testing");
});

it("counts a document outside the package that links the file an export points to", () => {
  expect(
    uncalled([
      {
        file: ".agents/skills/build-ui/SKILL.md",
        text: "Use [Heading](github:owner/repo/libs/kit/src/heading.tsx#Heading).",
      },
    ]),
  ).not.toContain("@fixture/kit/heading");
});

it("does not count a link from the package's own documents or from code", () => {
  expect(
    uncalled([
      { file: "libs/kit/AGENTS.md", text: "See libs/kit/src/heading.tsx." },
      { file: "apps/site/vite.config.ts", text: 'entry: "libs/kit/src/heading.tsx"' },
    ]),
  ).toContain("@fixture/kit/heading");
});
