import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, String as Str, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkFallowEntries } from "./fallow-entries.ts";

/** @hime5 msch.test.fallow-entries.workspace-manifest */
const WORKSPACE = "packages:\n  - apps/*\n";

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

/** @hime5 msch.test.fallow-entries.reports-listed-files */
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

/** @hime5 msch.test.fallow-entries.accepts-conventions */
const acceptsConventions = Effect.gen(function* acceptsConventions() {
  const found = yield* locationsIn({
    ".fallowrc.jsonc": `{\n  "entry": ["*/*/bin/*.ts"],\n  "framework": [{ "name": "auth", "entryPoints": ["auth.config.ts", "src/app/server/index.{ts,tsx}"], "alwaysUsed": ["src/app/routeTree.gen.ts"] }],\n  "dynamicallyLoaded": ["apps/web/src/worker.ts"],\n}\n`,
  });

  expect(found).toStrictEqual([]);
});

/** @hime5 msch.test.fallow-entries.reports-listed-files-in-vite-config */
const reportsListedFilesInViteConfig = Effect.gen(function* reportsListedFilesInViteConfig() {
  const found = yield* locationsIn({
    "vite.config.ts": `export default {\n  pack: { entry: ["src/index.ts"] },\n  fallow: { entry: ["apps/web/src/main.ts"] },\n};\n`,
  });

  expect(found).toStrictEqual(["listed-entry vite.config.ts:3:21"]);
});

/** @hime5 msch.test.fallow-entries.hooks */
const HOOKS = `{ "modules": ["./guard.ts"], "hooks": {} }\n`;

/** @hime5 msch.test.fallow-entries.reports-launched-entries */
const reportsLaunchedEntries = Effect.gen(function* reportsLaunchedEntries() {
  const found = yield* locationsIn({
    "plugins/tools/.claude-plugin/plugin.json": `{ "name": "tools" }\n`,
    "plugins/tools/hooks/hooks.json": HOOKS,
    "plugins/tools/hooks/guard.ts": "export {};\n",
    "plugins/tools/related-skills/index.ts": "export {};\n",
    "vite.config.ts": `export default {\n  fallow: { entry: ["plugins/*/hooks/*.ts", "plugins/*/related-skills/*.ts"] },\n};\n`,
  });

  expect(found).toStrictEqual(["listed-entry vite.config.ts:2:21"]);
});

layer(fixtureLayer)("fallow entries", (it) => {
  it.effect(
    "reports an entry pattern whose files the plugins and SKILL.md commands already start",
    () => reportsLaunchedEntries,
  );

  it.effect(
    "reports an entry pattern that names files one by one in the fallow section of vite.config.ts",
    () => reportsListedFilesInViteConfig,
  );

  it.effect("reports an entry pattern that names files one by one", () => reportsListedFiles);

  it.effect("accepts patterns that every workspace uses the same way", () => acceptsConventions);
});
