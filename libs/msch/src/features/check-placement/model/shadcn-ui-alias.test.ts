import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkSourceAliases } from "./source-aliases.ts";

/**
 * pnpm workspace listing that puts the fixture packages under apps and libs.
 * @hime5 msch.test.shadcn-ui-alias.workspace
 */
const WORKSPACE = "packages:\n  - apps/*\n  - libs/*\n";

/**
 * Package manifest mapping the hash import prefix to src, so a ui alias written with it can
 * resolve.
 * @hime5 msch.test.shadcn-ui-alias.imports
 */
const IMPORTS = `{ "name": "web", "imports": { "#/*": "./src/*" } }`;

/** Builds a components.json whose ui alias points at the given path. */
const shadcnConfig = (ui: string): string => `{ "aliases": { "ui": "${ui}" } }`;

/**
 * Runs the source alias checks on a fixture repository and keeps only the shadcn ui alias findings.
 */
const rulesIn = Effect.fn("rulesIn")(function* rulesIn(contents: Readonly<Record<string, string>>) {
  const root = yield* gitRepositoryWith({ "pnpm-workspace.yaml": WORKSPACE, ...contents });
  const files = yield* RepositoryFiles;
  const problems = yield* checkSourceAliases(root);
  return pipe(
    problems,
    Arr.filter(({ rule }) => rule === "shadcn-ui-alias"),
    Arr.map(({ file, rule }) => `${rule} ${files.relative(root, file)}`),
  );
});

/**
 * Checks that a components.json is reported when its ui alias reaches no directory of the
 * workspace, including a package-name alias.
 * @hime5 msch.test.shadcn-ui-alias.reports-unresolved-aliases
 */
const reportsUnresolvedAliases = Effect.gen(function* reportsUnresolvedAliases() {
  const found = yield* rulesIn({
    "apps/resolved/package.json": IMPORTS,
    "apps/resolved/components.json": shadcnConfig("#/shared/ui"),
    "apps/resolved/src/shared/ui/button.tsx": "export const Button = 1;\n",
    "apps/missing/package.json": IMPORTS,
    "apps/missing/components.json": shadcnConfig("#/shared/ui"),
    "apps/missing/src/app/index.ts": "export const app = 1;\n",
    "libs/package-alias/package.json": `{ "name": "@workspace/ui" }`,
    "libs/package-alias/components.json": shadcnConfig("@workspace/ui/components"),
    "libs/package-alias/src/shared/ui/button.tsx": "export const Button = 1;\n",
    "libs/plain/package.json": `{ "name": "plain" }`,
  });

  expect(found).toStrictEqual([
    "shadcn-ui-alias apps/missing/components.json",
    "shadcn-ui-alias libs/package-alias/components.json",
  ]);
});

layer(fixtureLayer)("shadcn ui alias", (it) => {
  it.effect(
    "reports a components.json whose ui alias does not resolve to a directory of the workspace",
    () => reportsUnresolvedAliases,
  );
});
