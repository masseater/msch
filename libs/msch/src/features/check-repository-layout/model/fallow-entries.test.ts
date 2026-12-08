import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, String as Str, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkFallowEntries } from "./fallow-entries.ts";

/**
 * pnpm workspace manifest of the fixture, declaring the apps directory as workspaces.
 * @hime5 msch.test.fallow-entries.workspace-manifest
 */
const WORKSPACE = "packages:\n  - apps/*\n";

/**
 * Runs the fallow entry check over a fixture repository and returns sorted "rule file:line:column"
 * strings.
 */
const locationsIn = Effect.fn("locationsIn")(function* locationsIn(
  contents: Readonly<Record<string, string>>,
) {
  const root = yield* gitRepositoryWith({
    "pnpm-workspace.yaml": WORKSPACE,
    "apps/web/package.json": `{ "name": "web" }`,
    ...contents,
  });
  const files = yield* RepositoryFiles;
  const problems = yield* checkFallowEntries(root);
  const locations = pipe(
    problems,
    Arr.map(
      ({ file, line, column, rule }) => `${rule} ${files.relative(root, file)}:${line}:${column}`,
    ),
  );
  return Arr.sort(locations, Str.Order);
});

/**
 * Checks that entry patterns naming single files in .fallowrc.jsonc and a fallow plugin file are
 * reported at the offending pattern.
 * @hime5 msch.test.fallow-entries.reports-listed-files
 */
const reportsListedFiles = Effect.gen(function* reportsListedFiles() {
  const found = yield* locationsIn({
    ".fallowrc.jsonc": `{\n  // entries\n  "entry": ["*/*/bin/*.ts", "apps/web/src/main.ts"],\n}\n`,
    "fallow-plugin-tools.jsonc": `{ "name": "tools", "entryPoints": ["apps/*/run.ts", "tools/a/b.ts"] }\n`,
  });

  expect(found).toStrictEqual([
    "listed-entry .fallowrc.jsonc:3:29",
    "listed-entry fallow-plugin-tools.jsonc:1:53",
  ]);
});

/**
 * Checks that glob entry patterns and framework, always-used and dynamically loaded settings raise
 * nothing.
 * @hime5 msch.test.fallow-entries.accepts-conventions
 */
const acceptsConventions = Effect.gen(function* acceptsConventions() {
  const found = yield* locationsIn({
    ".fallowrc.jsonc": `{\n  "entry": ["*/*/bin/*.ts"],\n  "framework": [{ "name": "auth", "entryPoints": ["auth.config.ts", "src/app/server/index.{ts,tsx}"], "alwaysUsed": ["src/app/routeTree.gen.ts"] }],\n  "dynamicallyLoaded": ["apps/web/src/worker.ts"],\n}\n`,
  });

  expect(found).toStrictEqual([]);
});

/**
 * Checks that a single-file entry in the fallow section of vite.config.ts is reported while the
 * pack entry is left alone.
 * @hime5 msch.test.fallow-entries.reports-listed-files-in-vite-config
 */
const reportsListedFilesInViteConfig = Effect.gen(function* reportsListedFilesInViteConfig() {
  const found = yield* locationsIn({
    "vite.config.ts": `export default {\n  pack: { entry: ["src/index.ts"] },\n  fallow: { entry: ["apps/web/src/main.ts"] },\n};\n`,
  });

  expect(found).toStrictEqual(["listed-entry vite.config.ts:3:21"]);
});

layer(fixtureLayer)("fallow entries", (it) => {
  it.effect(
    "reports an entry pattern that names files one by one in the fallow section of vite.config.ts",
    () => reportsListedFilesInViteConfig,
  );

  it.effect("reports an entry pattern that names files one by one", () => reportsListedFiles);

  it.effect("accepts patterns that every workspace uses the same way", () => acceptsConventions);
});
