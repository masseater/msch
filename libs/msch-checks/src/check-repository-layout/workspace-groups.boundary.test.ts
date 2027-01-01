import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, String as Str, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkWorkspaceGroups } from "./workspace-groups.ts";

const findingsIn = Effect.fn(function* findingsIn(
  packages: string,
  contents: Readonly<Record<string, string>>,
) {
  const root = yield* gitRepositoryWith({
    "package.json": '{ "name": "example", "private": true }\n',
    "pnpm-workspace.yaml": `packages: [${packages}]\n`,
    "vite.config.ts": "export default {};\n",
    ...contents,
  });
  const files = yield* RepositoryFiles;
  const problems = yield* checkWorkspaceGroups(root);
  const found = pipe(
    problems,
    Arr.map(({ file, rule }) => `${rule} ${files.relative(root, file)}`),
  );
  return Arr.sort(found, Str.Order);
});

/** @hime5 msch.test.workspace-groups.module */
const MODULE = "export {};\n";

/** @hime5 msch.test.workspace-groups.passes-the-standard-layout */
const passesTheStandardLayout = Effect.gen(function* passesTheStandardLayout() {
  const found = yield* findingsIn("apps/*, libs/*/*, tools/*, infra, plugins/*", {
    "apps/web/package.json": '{ "name": "web" }\n',
    "apps/web/src/index.ts": MODULE,
    "libs/group/kit/package.json": '{ "name": "kit" }\n',
    "tools/build/package.json": '{ "name": "build" }\n',
    "infra/package.json": '{ "name": "infra" }\n',
    "infra/stack.ts": MODULE,
    "plugins/mod/package.json": '{ "name": "mod" }\n',
    "vitest.config.mts": MODULE,
    "env.d.ts": MODULE,
    ".github/actions/run.ts": MODULE,
    "patches/crates/dep/src/lib.rs": "pub fn run() {}\n",
    ".gitattributes": "third/** linguist-vendored\n",
    "third/lib.js": MODULE,
    "docs/guide.md": "# Guide\n",
    "renovate.json": "{}\n",
  });

  expect(found).toStrictEqual([]);
});

/** @hime5 msch.test.workspace-groups.reports-workspaces-elsewhere */
const reportsWorkspacesElsewhere = Effect.gen(function* reportsWorkspacesElsewhere() {
  const found = yield* findingsIn("apps/*, packages/*, site", {
    "apps/web/package.json": '{ "name": "web" }\n',
    "packages/kit/package.json": '{ "name": "kit" }\n',
    "packages/kit/src/index.ts": MODULE,
    "site/package.json": '{ "name": "site" }\n',
  });

  expect(found).toStrictEqual([
    "workspace-placement packages/kit/package.json",
    "workspace-placement site/package.json",
  ]);
});

/** @hime5 msch.test.workspace-groups.reports-code-at-the-root */
const reportsCodeAtTheRoot = Effect.gen(function* reportsCodeAtTheRoot() {
  const found = yield* findingsIn("apps/*", {
    "apps/web/package.json": '{ "name": "web" }\n',
    "web/App.svelte": "<p>web</p>\n",
    "serve.mjs": MODULE,
    "setup.sh": "echo setup\n",
    "src/a.ts": MODULE,
    "src/b.ts": MODULE,
    "src/tool.config.ts": MODULE,
    "crates/core/src/lib.rs": "pub fn run() {}\n",
    "application/main.cs": "class Main {}\n",
  });

  expect(found).toStrictEqual([
    "root-code application/main.cs",
    "root-code crates/core/src/lib.rs",
    "root-code serve.mjs",
    "root-code setup.sh",
    "root-code src/a.ts",
    "root-code web/App.svelte",
  ]);
});

const configWith = (groups: string): string =>
  `export default { msch: { workspaceGroups: [${groups}] } };\n`;

/** @hime5 msch.test.workspace-groups.allows-added-groups */
const allowsAddedGroups = Effect.gen(function* allowsAddedGroups() {
  const contents = {
    "songs/one/package.json": '{ "name": "one" }\n',
    "songs/one/src/index.ts": MODULE,
  };
  const used = yield* findingsIn("songs/*", {
    ...contents,
    "bots/one/bot.ts": MODULE,
    "vite.config.ts": configWith('"songs", "bots"'),
  });
  const idle = yield* findingsIn("songs/*", {
    ...contents,
    "serve.mjs": MODULE,
    "vite.config.ts": configWith('"songs", "bots", "apps", "serve.mjs"'),
  });

  expect(used).toStrictEqual([]);
  expect(idle).toStrictEqual([
    "root-code serve.mjs",
    "unused-workspace-group vite.config.ts",
    "unused-workspace-group vite.config.ts",
    "unused-workspace-group vite.config.ts",
  ]);
});

layer(fixtureLayer)("workspace groups", (it) => {
  it.effect(
    "passes workspaces in the standard groups, and settings, declarations, hidden and vendored files outside them",
    () => passesTheStandardLayout,
  );

  it.effect("reports a workspace outside the groups", () => reportsWorkspacesElsewhere);

  it.effect(
    "reports code outside the groups once for each top-level entry",
    () => reportsCodeAtTheRoot,
  );

  it.effect(
    "allows the groups the root config adds and reports the ones it does not need",
    () => allowsAddedGroups,
  );
});
