import { layer } from "@effect/vitest";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkTestFixtures } from "./test-fixtures.ts";

const findingsFor = Effect.fn("findingsFor")(function* findingsFor(
  files: Readonly<Record<string, string>>,
) {
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith(files);
  const found = yield* checkTestFixtures(root);
  return pipe(
    sortProblems(found),
    Arr.map((problem) => `${repositoryFiles.relative(root, problem.file)} ${problem.rule}`),
  );
});

/** @hime5 msch.test.test-fixtures.rejects-support-files */
const rejectsSupportFiles = Effect.gen(function* rejectsSupportFiles() {
  const findings = yield* findingsFor({
    ".gitattributes": "vendored/** linguist-vendored\ngenerated/** linguist-generated\n",
    "libs/kit/src/parse.test.support.ts": "export const helper = 1;\n",
    "libs/kit/src/parse.test.cases.ts": "export const helper = 1;\n",
    "libs/kit/src/parse.test.helpers.ts": "export const helper = 1;\n",
    "apps/site/src/page.test.support.tsx": "export const helper = 1;\n",
    "apps/site/src/styles.test.support.css": "body {}\n",
    "apps/site/src/styles.test.css": "body {}\n",
    "libs/kit/src/parse.spec.support.js": "export const helper = 1;\n",
    "libs/kit/src/parse.test.ts": "export {};\n",
    "libs/kit/src/parse.boundary.test.ts": "export {};\n",
    "vendored/a.test.support.ts": "export const ok = 1;\n",
    "generated/b.spec.support.ts": "export const ok = 1;\n",
  });

  expect(findings).toStrictEqual([
    "apps/site/src/page.test.support.tsx no-test-support",
    "apps/site/src/styles.test.support.css no-test-support",
    "libs/kit/src/parse.spec.support.js no-test-support",
    "libs/kit/src/parse.test.cases.ts no-test-support",
    "libs/kit/src/parse.test.helpers.ts no-test-support",
    "libs/kit/src/parse.test.support.ts no-test-support",
  ]);
});

/** @hime5 msch.test.test-fixtures.rejects-unbacked-fixture-scripts */
const rejectsUnbackedFixtureScripts = Effect.gen(function* rejectsUnbackedFixtureScripts() {
  const findings = yield* findingsFor({
    ".gitattributes": "vendored/** linguist-vendored\ngenerated/** linguist-generated\n",
    LICENSE: "MIT\n",
    "libs/kit/LICENSE": "MIT\n",
    "libs/kit/src/fixtures/helper.ts": "export const bad = 1;\n",
    "libs/kit/src/fixtures/nested/run.mjs": "export const bad = 1;\n",
    "libs/kit/src/fixtures/sample.json": '{"ok":true}\n',
    "libs/kit/src/fixtures/upstream/LICENSE": "MIT\n",
    "libs/kit/src/fixtures/upstream/case.ts": "export const ok = 1;\n",
    "libs/kit/src/fixtures/upstream/deep/case.tsx": "export const ok = 1;\n",
    "apps/site/fixtures/LICENSE": "MIT\n",
    "apps/site/fixtures/corpus.js": "export const ok = 1;\n",
    "vendored/fixtures/case.ts": "export const ok = 1;\n",
    "generated/fixtures/case.ts": "export const ok = 1;\n",
  });

  expect(findings).toStrictEqual([
    "libs/kit/src/fixtures/helper.ts no-fixture-script",
    "libs/kit/src/fixtures/nested/run.mjs no-fixture-script",
  ]);
});

/** @hime5 msch.test.test-fixtures.accepts-pure-fixtures */
const acceptsPureFixtures = Effect.gen(function* acceptsPureFixtures() {
  const findings = yield* findingsFor({
    "libs/kit/src/parse.test.fixture.ts": Arr.join(
      [
        'import type { Input } from "./parse.ts";',
        "type LocalAlias = readonly number[];",
        "export interface Case { readonly name: string; readonly count: number; }",
        'const BASE = { name: "alpha", count: 1 } as const;',
        "const NEG = -2;",
        "const POS = +3;",
        "const FLAG = !false;",
        "const LIST: LocalAlias = [1, NEG, POS] as const;",
        `const LABEL = \`case-\${BASE.name}\`;`,
        "const FIRST = (LIST[0]) satisfies number;",
        "export const CASES: readonly Case[] = [{ ...BASE, name: LABEL, count: FIRST }];",
        "export { FLAG };",
        "export type { Input };",
      ],
      "\n",
    ),
  });

  expect(findings).toStrictEqual([]);
});

/** @hime5 msch.test.test-fixtures.rejects-impure-fixtures */
const rejectsImpureFixtures = Effect.gen(function* rejectsImpureFixtures() {
  const findings = yield* findingsFor({
    "libs/kit/src/bad-ext.test.fixture.tsx": "export const x = 1;\n",
    "libs/kit/src/bad-js.test.fixture.js": "export const x = 1;\n",
    "libs/kit/src/fn-decl.test.fixture.ts": "export function make() { return 1; }\n",
    "libs/kit/src/arrow.test.fixture.ts": "export const make = () => 1;\n",
    "libs/kit/src/fn-expr.test.fixture.ts": "export const make = function () { return 1; };\n",
    "libs/kit/src/class-decl.test.fixture.ts": "export class Box {}\n",
    "libs/kit/src/class-expr.test.fixture.ts": "export const Box = class {};\n",
    "libs/kit/src/method.test.fixture.ts": "export const obj = { run() { return 1; } };\n",
    "libs/kit/src/getter.test.fixture.ts": "export const obj = { get x() { return 1; } };\n",
    "libs/kit/src/call.test.fixture.ts": 'export const x = String("a");\n',
    "libs/kit/src/new-expr.test.fixture.ts": "export const x = new Map();\n",
    "libs/kit/src/tagged.test.fixture.ts": "const t = 1;\nexport const x = String.raw`a`;\n",
    "libs/kit/src/dyn-import.test.fixture.ts": 'export const x = import("./a.ts");\n',
    "libs/kit/src/value-import.test.fixture.ts":
      'import { a } from "./a.ts";\nexport const x = 1;\n',
    "libs/kit/src/export-all.test.fixture.ts": 'export * from "./a.ts";\n',
    "libs/kit/src/if-stmt.test.fixture.ts": "if (true) {}\n",
    "libs/kit/src/let-decl.test.fixture.ts": "export let x = 1;\n",
    "libs/kit/src/as-cast.test.fixture.ts": "export const x = 1 as unknown;\n",
    "libs/kit/src/non-local-id.test.fixture.ts": "export const x = process.env;\n",
  });

  expect(findings).toStrictEqual([
    "libs/kit/src/arrow.test.fixture.ts pure-test-fixture",
    "libs/kit/src/as-cast.test.fixture.ts pure-test-fixture",
    "libs/kit/src/bad-ext.test.fixture.tsx pure-test-fixture",
    "libs/kit/src/bad-js.test.fixture.js pure-test-fixture",
    "libs/kit/src/call.test.fixture.ts pure-test-fixture",
    "libs/kit/src/class-decl.test.fixture.ts pure-test-fixture",
    "libs/kit/src/class-expr.test.fixture.ts pure-test-fixture",
    "libs/kit/src/dyn-import.test.fixture.ts pure-test-fixture",
    "libs/kit/src/export-all.test.fixture.ts pure-test-fixture",
    "libs/kit/src/fn-decl.test.fixture.ts pure-test-fixture",
    "libs/kit/src/fn-expr.test.fixture.ts pure-test-fixture",
    "libs/kit/src/getter.test.fixture.ts pure-test-fixture",
    "libs/kit/src/if-stmt.test.fixture.ts pure-test-fixture",
    "libs/kit/src/let-decl.test.fixture.ts pure-test-fixture",
    "libs/kit/src/method.test.fixture.ts pure-test-fixture",
    "libs/kit/src/new-expr.test.fixture.ts pure-test-fixture",
    "libs/kit/src/non-local-id.test.fixture.ts pure-test-fixture",
    "libs/kit/src/tagged.test.fixture.ts pure-test-fixture",
    "libs/kit/src/value-import.test.fixture.ts pure-test-fixture",
  ]);
});

/** @hime5 msch.test.test-fixtures.url-loaded-scripts */
const urlLoadedScripts = Effect.gen(function* urlLoadedScripts() {
  const findings = yield* findingsFor({
    "libs/view/src/mix.test.worklet.ts": "export const loaded = 1;\n",
    "libs/view/src/mount.test.ts": Arr.join(
      [
        'const worklets = import.meta.glob("./mix.test.worklet.ts", { query: "?worker&url" });',
        "export {};",
      ],
      "\n",
    ),
    "libs/view/src/unused.test.worklet.ts": "export const unused = 1;\n",
    "libs/view/src/leaked.test.worklet.ts": "export const leaked = 1;\n",
    "libs/view/src/player.ts":
      'export const url = new URL("./leaked.test.worklet.ts", import.meta.url);\n',
    "libs/view/src/other/mount.test.ts": 'export const elsewhere = "./mix.test.worklet.ts";\n',
  });

  expect(findings).toStrictEqual([
    "libs/view/src/leaked.test.worklet.ts test-only-script",
    "libs/view/src/unused.test.worklet.ts test-only-script",
  ]);
});

/** @hime5 msch.test.test-fixtures.test-kits */
const testKits = Effect.gen(function* testKits() {
  const findings = yield* findingsFor({
    "plugins/mod/hooks/shared.test.kit.ts": "export const shared = 1;\n",
    "plugins/mod/hooks/hook.test.ts": Arr.join(
      [
        'import { test } from "claude-code/testing";',
        'import { shared } from "./shared.test.kit.js";',
        "test(String(shared), () => {});",
      ],
      "\n",
    ),
    "plugins/mod/hooks/vitest.test.kit.ts": "export const vitest = 1;\n",
    "plugins/mod/hooks/vitest.test.ts": Arr.join(
      [
        'import { test } from "vite-plus/test";',
        'import { vitest } from "./vitest.test.kit.ts";',
        "test(String(vitest), () => {});",
      ],
      "\n",
    ),
    "plugins/mod/hooks/leaked.test.kit.ts": "export const leaked = 1;\n",
    "plugins/mod/hooks/register.ts": 'export { leaked } from "./leaked.test.kit.js";\n',
  });

  expect(findings).toStrictEqual([
    "plugins/mod/hooks/leaked.test.kit.ts test-only-script",
    "plugins/mod/hooks/vitest.test.kit.ts test-only-script",
  ]);
});

layer(fixtureLayer)("test-fixtures", (it) => {
  it.effect(
    "rejects *.test.support.* and *.spec.support.* files unless vendored or generated",
    () => rejectsSupportFiles,
  );

  it.effect(
    "rejects scripts inside fixtures/ unless backed by a LICENSE in the fixtures/ subtree or vendored/generated",
    () => rejectsUnbackedFixtureScripts,
  );

  it.effect(
    "accepts *.test.fixture.ts files containing only pure value consts and type declarations",
    () => acceptsPureFixtures,
  );

  it.effect(
    "rejects impure *.test.fixture.ts constructs and disallowed *.test.fixture.<ext> extensions",
    () => rejectsImpureFixtures,
  );

  it.effect(
    "accepts a *.test.worklet.ts that only tests load by URL and rejects one that nothing or production code loads",
    () => urlLoadedScripts,
  );

  it.effect(
    "accepts a *.test.kit.ts that only claude-code/testing tests import and rejects one that a Vitest test or production code imports",
    () => testKits,
  );
});
