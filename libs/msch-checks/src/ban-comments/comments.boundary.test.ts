import { layer } from "@effect/vitest";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Option, Schema, pipe } from "effect";
import { expect } from "vite-plus/test";

import type { Allowance } from "./comment-allowances.ts";
import { checkComments } from "./comments.ts";

/** @hime5 msch.test.comments.sha */
const SHA = "3d3c42e5aac5ba805825da76410c181273ba90b1";

/** @hime5 msch.test.comments.typescript */
const TYPESCRIPT = ["**/*.ts"];

/** @hime5 msch.test.comments.concept */
const CONCEPT: Allowance = { files: TYPESCRIPT, above: "value-const", tag: "hime5", value: "id" };

/** @hime5 msch.test.comments.internal */
const INTERNAL: Allowance = { files: TYPESCRIPT, above: "export", tag: "internal" };

const toJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

const findingsFor = Effect.fn(function* findingsFor(
  files: Readonly<Record<string, string>>,
  allow?: readonly Allowance[],
) {
  const repositoryFiles = yield* RepositoryFiles;
  const config = yield* Option.match(Option.fromUndefinedOr(allow), {
    onNone: () => Effect.succeed({}),
    onSome: (entries) =>
      toJson({ msch: { comments: { allow: entries } } }).pipe(
        Effect.map((json) => ({ "vite.config.ts": `export default ${json};\n` })),
      ),
  });
  const root = yield* gitRepositoryWith({ ...files, ...config });
  const problems = yield* checkComments(root);
  return pipe(
    sortProblems(problems),
    Arr.map(
      (problem) =>
        `${repositoryFiles.relative(root, problem.file)}:${String(problem.line)}:${String(problem.column)} ${problem.rule}`,
    ),
  );
});

/** @hime5 msch.test.comments.every-language-fixtures */
const EVERY_LANGUAGE_FIXTURES: Readonly<Record<string, string>> = {
  "src/main.ts": 'const URL_TEXT = "https://example.com";\n// says what the code says\n',
  "src/view.tsx": "const View = () => <div>{/* hidden */}</div>;\n",
  "src/lib.rs": '/// Explains the function.\nfn main() { let text = "// not a comment"; }\n',
  "src/Mod.cs": "class Mod { int Count; // why it counts\n}\n",
  "scripts/run.sh": '#!/usr/bin/env bash\n# what it runs\necho "# kept"\n',
  "scripts/run.ps1": "# what it runs\nWrite-Output 'x'\n",
  "scripts/check": "#!/usr/bin/env tsx\nconst value: number = 1; // typed\n",
  "alias-comments.yaml": "a: &a [1, 2]\nb:\n  - *a # trail\n",
  "pages/index.html":
    "<!-- page -->\n<style>/* layout */ a { color: red; }</style>\n<script type=\"module\">\n  // step\n  const url = 'https://a//b';\n</script>\n",
  "pages/typed.html":
    '<script lang="tsx">\nconst value: number = 1; // typed\n</script>\n<script>#!/bin/sh\n</script>\n',
  "build/Directory.Build.props": "<Project>\n  <!-- shared -->\n</Project>\n",
  "shaders/glow.frag": "// note: kept by the allow list\n/* glow */\nvoid main() {}\n",
  ".github/workflows/ci.yml": `jobs:\n  a:\n    steps:\n      - uses: actions/checkout@${SHA} # v7.0.1\n      # check out first\n      - run: echo "#1" # v1.0.0\n`,
  "mise.toml": '# tools\n[tools]\nnode = "26"\n',
  "migrations/0001.sql":
    "CREATE TABLE t (id integer);\n--> statement-breakpoint\n-- adds the index\nCREATE INDEX i ON t (id);\n",
  "container/Dockerfile": "# syntax=docker/dockerfile:1\n# base image\nFROM node:26\n",
};

/** @hime5 msch.test.comments.flags-comments-in-every-language */
const flagsCommentsInEveryLanguage = Effect.gen(function* flagsCommentsInEveryLanguage() {
  const findings = yield* findingsFor(EVERY_LANGUAGE_FIXTURES, [
    { files: ["shaders/**"], field: "note" },
    { files: ["**/*"], hashbang: true },
    { files: [".github/**/*.yml"], after: "uses", version: true },
  ]);

  expect(findings).toStrictEqual([
    ".github/workflows/ci.yml:5:7 comment",
    ".github/workflows/ci.yml:6:24 comment",
    "alias-comments.yaml:3:8 comment",
    "build/Directory.Build.props:2:3 comment",
    "container/Dockerfile:2:1 comment",
    "migrations/0001.sql:2:1 comment",
    "migrations/0001.sql:3:1 comment",
    "mise.toml:1:1 comment",
    "pages/index.html:1:1 comment",
    "pages/index.html:2:8 comment",
    "pages/index.html:4:3 comment",
    "pages/typed.html:2:26 comment",
    "pages/typed.html:4:9 comment",
    "scripts/check:2:26 comment",
    "scripts/run.ps1:1:1 comment",
    "scripts/run.sh:2:1 comment",
    "shaders/glow.frag:2:1 comment",
    "src/Mod.cs:1:24 comment",
    "src/lib.rs:1:1 comment",
    "src/main.ts:2:1 comment",
    "src/view.tsx:1:26 comment",
  ]);
});

/** @hime5 msch.test.comments.passes-configured-tags-and-skipped-files */
const passesConfiguredTagsAndSkippedFiles = Effect.gen(
  function* passesConfiguredTagsAndSkippedFiles() {
    const findings = yield* findingsFor(
      {
        "src/main.ts":
          "/** @internal */\nexport const A = () => 1;\n/** @hime5 status */\nconst B = 2;\n/**\n * @hime5 kind\n * @internal\n */\nexport const C = 3;\n/** @hime5 scope */\nconst D = 4;\n",
        "src/Protocol.g.cs": "// <auto-generated />\nclass P {}\n",
        "libs/kit/upstream/copied.ts": "// kept as the upstream wrote it\n",
        "libs/kit/src/fixtures/input.ts": "// oxlint-disable-next-line -- a checker input\n",
        ".gitattributes": "*.g.cs linguist-generated\n",
      },
      [CONCEPT, INTERNAL],
    );

    expect(findings).toStrictEqual([]);
  },
);

/** @hime5 msch.test.comments.applies-defaults-without-settings */
const appliesDefaultsWithoutSettings = Effect.gen(function* appliesDefaultsWithoutSettings() {
  const findings = yield* findingsFor({
    "src/main.ts":
      "/** @internal */\nconst A = 1;\n/** @hime5 status */\nconst B = 2;\n/** @stability experimental */\nconst E = 5;\n",
    "src/distinct.ts": Arr.join(
      [
        "/**\n * @hime5 print.modes\n * @hime5-distinct Print modes are decoupled from UI theme\n */\nexport const PRINT_MODES = ['light', 'dark'] as const;",
        "/**\n * @hime5 css.scheme\n * @hime5-distinct CSS color-scheme media union\n */\nexport type CssScheme = 'light' | 'dark';",
        "/**\n * @hime5 empty.reason\n * @hime5-distinct\n */\nexport const EMPTY_REASON = ['a', 'b'] as const;",
        "/**\n * @hime5 multiline.reason\n * @hime5-distinct First line\n *   second line\n */\nexport const MULTILINE_REASON = ['a', 'b'] as const;",
        "/** @hime5-distinct Not a value const */\nexport const fn = () => 1;",
        "/** @hime5-distinct Derived type */\nexport type Derived = typeof PRINT_MODES;",
        "",
      ],
      "\n",
    ),
    "src/cli.ts": "#!/usr/bin/env node\nconst C = 3;\n",
    "src/env.d.ts": '/// <reference types="vite/client" />\n',
    "scripts/lint.sh": "# shellcheck source=./env.sh\necho $A\n",
    "drizzle-guild/0001_init/migration.sql":
      "CREATE TABLE t (id integer);\n--> statement-breakpoint\n-- statement-breakpoint\nCREATE INDEX i ON t (id);--> statement-breakpoint\n",
  });

  expect(findings).toStrictEqual([
    "drizzle-guild/0001_init/migration.sql:3:1 comment",
    "scripts/lint.sh:1:1 comment",
    "src/distinct.ts:11:1 comment",
    "src/distinct.ts:16:1 comment",
    "src/distinct.ts:22:1 comment",
    "src/distinct.ts:24:1 comment",
    "src/env.d.ts:1:1 comment",
    "src/main.ts:1:1 comment",
    "src/main.ts:5:1 comment",
  ]);
});

/** @hime5 msch.test.comments.flags-prose-docs */
const flagsProseDocs = Effect.gen(function* flagsProseDocs() {
  const findings = yield* findingsFor(
    {
      "src/main.ts":
        "/**\n * The greeting the page opens with.\n */\nexport const GREETING = 'hi';\n/**\n * The farewell.\n * @hime5 farewell\n */\nexport const FAREWELL = 'bye';\n/** @hime5 welcome */\nexport const WELCOME = 'welcome';\n/** @stability experimental */\nexport const NEXT = 'next';\n",
    },
    [CONCEPT],
  );

  expect(findings).toStrictEqual([
    "src/main.ts:1:1 comment",
    "src/main.ts:5:1 comment",
    "src/main.ts:12:1 comment",
  ]);
});

/** @hime5 msch.test.comments.flags-suppressions */
const flagsSuppressions = Effect.gen(function* flagsSuppressions() {
  const findings = yield* findingsFor(
    {
      "src/main.ts":
        "// oxlint-disable-next-line eslint/no-console -- prints the report\nconsole.log(1);\n/* eslint-disable */\n// @ts-expect-error -- wrong type\nconst A: number = 'a';\n",
      "src/copy.ts": "// textlint-disable prh\nconst T = 'a';\n// textlint-enable prh\n",
      "scripts/lint.sh": "# shellcheck disable=SC2086\necho $A\n",
      ".github/workflows/ci.yml":
        "jobs:\n  a:\n    steps:\n      - run: echo # zizmor: ignore[template-injection]\n",
      "src/key.ts": "const KEY = 'x'; // gitleaks:allow\n",
    },
    [
      { files: ["**/*"], text: "oxlint-disable-next-line eslint/no-console -- prints the report" },
      { files: ["**/*"], text: "textlint-disable prh" },
    ],
  );

  expect(findings).toStrictEqual([
    ".github/workflows/ci.yml:4:19 suppression",
    "scripts/lint.sh:1:1 suppression",
    "src/copy.ts:1:1 suppression",
    "src/copy.ts:3:1 suppression",
    "src/key.ts:1:18 suppression",
    "src/main.ts:1:1 suppression",
    "src/main.ts:3:1 suppression",
    "src/main.ts:4:1 suppression",
    "vite.config.ts:1:46 unused-comment-allowance",
    "vite.config.ts:1:138 unused-comment-allowance",
  ]);
});

/** @hime5 msch.test.comments.flags-directives-that-nothing-uses */
const flagsDirectivesThatNothingUses = Effect.gen(function* flagsDirectivesThatNothingUses() {
  const findings = yield* findingsFor({
    "src/fetch.ts": "/* v8 ignore start */\nrun();\n",
    "src/fetch.test.ts": "// @vitest-environment node\nconst D = 4;\n",
  });

  expect(findings).toStrictEqual(["src/fetch.test.ts:1:1 comment", "src/fetch.ts:1:1 suppression"]);
});

/** @hime5 msch.test.comments.flags-allowances-that-nothing-matches */
const flagsAllowancesThatNothingMatches = Effect.gen(function* flagsAllowancesThatNothingMatches() {
  const findings = yield* findingsFor(
    {
      "src/main.ts": "// note: kept by the allow list\nconst A = 1;\n",
    },
    [
      { files: ["src/**"], field: "note" },
      { files: ["src/**"], field: "never" },
    ],
  );

  expect(findings).toStrictEqual(["vite.config.ts:1:82 unused-comment-allowance"]);
});

/** @hime5 msch.test.comments.placed-files */
const PLACED_FILES: Readonly<Record<string, string>> = {
  "src/main.ts": Arr.join(
    [
      "/** @hime5 status */\nexport const STATUS = 1;",
      "/** @hime5 run */\nexport const run = () => STATUS;",
      "/** @hime5 shape */\nexport interface Shape { readonly size: number }",
      "/** @hime5 mode */\nexport type Mode = typeof STATUS;",
      "/** @internal */\nexport const helper = () => 1;",
      "/** @internal */\nconst hidden = () => 1;",
      "/** @hime5 gap */\n\nconst GAP = hidden();",
      "/** @hime5 described Says what it is. */\nconst DESCRIBED = 2;",
      "/**\n * @hime5 combined\n * @stability experimental\n */\nexport const COMBINED = 3;",
      "/**\n * @hime5 all-three\n * @internal\n * @stability unstable\n */\nexport const ALL_THREE = 30;",
      "/**\n * @internal\n * @stability experimental\n */\nexport const previewHelper = () => ALL_THREE;",
      "/** @hime5 inline @internal */\nexport const INLINE = 4;",
      "/**\n * @hime5 twice\n * @hime5 again\n */\nexport const TWICE = 5;",
      "/**\n * @hime5 placed\n * @internal\n */\nconst PLACED = 6;",
      "/** @hime5 split */\n/** @internal */\nexport const SPLIT = 7;",
      "/** @hime5 split-line */ /** @internal */\nexport const SPLIT_LINE = 8;",
      "/**\n * @hime5 described-below\n * Says what it is on the next line.\n */\nexport const DESCRIBED_BELOW = 9;",
      "/** @hime5 @internal */\nexport const MISSING_ID = 10;",
      "/**\n * @hime5 blank-line\n *\n * @internal\n */\nexport const BLANK_LINE = 11;",
      "",
    ],
    "\n",
  ),
  "src/main.js": "/** @hime5 other */\nconst OTHER = 1;\n",
  "src/using.ts":
    'const { using } = { using: "値" };\n/** @hime5 after-using */\nexport const AFTER = using;\n',
  "src/cli.ts": "#!/usr/bin/env node\nconst C = 3;\n",
  "src/ambient.d.ts":
    'declare module "kit" {\n  /** @hime5 kit.shape */\n  interface Shape {\n    readonly size: number;\n  }\n}\n',
  "scripts/run.sh": "echo start\n#!/bin/sh\n",
  "pnpm-workspace.yaml":
    "overrides:\n  a: 1.0.0 # exit: upstream fixes it\ncatalog:\n  b: 1.0.0 # exit: misplaced\n# exit: alone\npackageExtensions:\n  c@^1.0.0: # exit: upstream fixes it\n    dependencies:\n      d: 1.0.0\n",
  "Cargo.toml":
    '[patch.crates-io]\nfoo = { git = "x" } # exit: upstream fixes it\n[dependencies]\nbar = "1" # exit: misplaced\n',
  "seq-path.yaml": "a:\n  - { b: 1 } # exit: flow item\n  - # exit: seq indicator\n    b: 1\n",
};

/** @hime5 msch.test.comments.placed-allowances */
const PLACED_ALLOWANCES: readonly Allowance[] = [
  CONCEPT,
  { files: TYPESCRIPT, above: "underived-type", tag: "hime5", value: "id" },
  INTERNAL,
  { files: TYPESCRIPT, above: "export", tag: "stability", value: ["experimental", "unstable"] },
  { files: ["**/*"], hashbang: true },
  {
    files: ["pnpm-workspace.yaml"],
    within: ["overrides", "patchedDependencies", "packageExtensions"],
    field: "exit",
  },
  { files: ["seq-path.yaml"], within: ["a"], field: "exit" },
  { files: ["Cargo.toml"], within: ["patch"], field: "exit" },
];

/** @hime5 msch.test.comments.allows-only-in-the-named-files-and-places */
const allowsOnlyInTheNamedFilesAndPlaces = Effect.gen(
  function* allowsOnlyInTheNamedFilesAndPlaces() {
    const findings = yield* findingsFor(PLACED_FILES, PLACED_ALLOWANCES);

    expect(findings).toStrictEqual([
      "Cargo.toml:4:11 comment",
      "pnpm-workspace.yaml:4:12 comment",
      "pnpm-workspace.yaml:5:1 comment",
      "scripts/run.sh:2:1 comment",
      "src/main.js:1:1 comment",
      "src/main.ts:3:1 comment",
      "src/main.ts:7:1 comment",
      "src/main.ts:11:1 comment",
      "src/main.ts:13:1 comment",
      "src/main.ts:16:1 comment",
      "src/main.ts:34:1 comment",
      "src/main.ts:36:1 comment",
      "src/main.ts:41:1 comment",
      "src/main.ts:46:1 comment",
      "src/main.ts:49:1 comment",
      "src/main.ts:51:1 comment",
      "src/main.ts:56:1 comment",
      "src/main.ts:58:1 comment",
    ]);
  },
);

layer(fixtureLayer)("comments", (it) => {
  it.effect(
    "flags comments in code, markup, configuration, and queries",
    () => flagsCommentsInEveryLanguage,
  );

  it.effect(
    "passes JSDoc of the configured tags, generated files, and files the lint ignores",
    () => passesConfiguredTagsAndSkippedFiles,
  );

  it.effect(
    "allows only what msch allows by default when nothing is configured",
    () => appliesDefaultsWithoutSettings,
  );

  it.effect("flags prose in JSDoc, even beside a tag", () => flagsProseDocs);

  it.effect("flags directives that no repository uses", () => flagsDirectivesThatNothingUses);

  it.effect(
    "flags every comment that turns a check off, even one the allow list matches",
    () => flagsSuppressions,
  );

  it.effect("flags allowances that match no comment", () => flagsAllowancesThatNothingMatches);

  it.effect(
    "allows a comment only in the files and the place its allowance names",
    () => allowsOnlyInTheNamedFilesAndPlaces,
  );
});
