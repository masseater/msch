import { layer } from "@effect/vitest";
import { listOf, sectionOf } from "@r_masseater/msch-workspace/merge-value";
import { matcher } from "@r_masseater/quinvaro/glob";
import { nodeServicesLayer } from "@r_masseater/repo-kit/node-repository-files";
import { Array as Arr, Effect, Option, Predicate, pipe } from "effect";
import { expect } from "vite-plus/test";

import { composedConfig } from "./composed-config.ts";

/** @hime5 msch.test.banned-files.banned */
const BANNED: readonly string[] = [
  "turbo.json",
  "nx.json",
  ".husky/pre-commit",
  "lefthook.yml",
  "knip.json",
  ".knip.jsonc",
  "knip.ts",
  ".jscpd.json",
  ".eslintrc.cjs",
  ".eslintrc",
  ".eslintignore",
  "apps/web/eslint.config.ts",
  ".prettierrc",
  ".prettierrc.yaml",
  ".prettierignore",
  "prettier.config.mjs",
  "jest.config.ts",
  "jest.config.json",
  "apps/web/wrangler.jsonc",
  "Pulumi.yaml",
  "Pulumi.dev.yaml",
  "infra/main.tf",
  ".claude/rules/style.md",
  "skills-lock.json",
  "fallow-plugin-site.jsonc",
  ".fallow/plugins/site.toml",
  ".oxlintrc",
  ".oxlintrc.json",
  ".oxlintrc.jsonc",
  ".oxlintignore",
  "oxlint.config.ts",
  ".lefthook.toml",
  ".lefthook/pre-push/check.sh",
  ".oxfmtrc",
  ".oxfmtrc.json",
  ".oxfmtrc.jsonc",
  ".textlintrc",
  ".textlintrc.json",
  ".textlintignore",
  ".markdownlint.yaml",
  ".markdownlint-cli2.jsonc",
  ".markdownlintignore",
  ".python-version",
  "notes/analysis.ipynb",
  "tools/plot/main.py",
  "tools/plot/pyproject.toml",
  "tools/plot/requirements-dev.txt",
  "tools/plot/uv.lock",
  "apps/server/Dockerfile",
  "apps/server/Dockerfile.dev",
  "apps/server/.dockerignore",
  "docker-compose.yml",
];

/** @hime5 msch.test.banned-files.kept */
const KEPT: readonly string[] = [
  "vite.config.ts",
  ".vite-hooks/pre-push",
  "apps/web/alchemy.run.ts",
  "apps/web/src/shared/lib/turbo.json.ts",
  "docs/wrangler.md",
  "apps/server/Containerfile",
  "apps/server/.containerignore",
  "compose.yaml",
  "libs/kit/src/generated/main.py",
];

type Facts = Parameters<typeof composedConfig>[0];

const isBannedWith = Effect.fn(function* isBannedWith(workspace: Facts["workspace"]) {
  const { bannedFiles } = yield* composedConfig({
    given: {},
    keys: Option.some(["bannedFiles"]),
    workspace,
    peers: Option.none(),
    usesCargo: false,
    run: Option.none(),
  });
  const bans = pipe(
    listOf(bannedFiles),
    Arr.map(sectionOf),
    Arr.map(({ files, excludeFiles }) => ({
      covers: matcher(pipe(listOf(files), Arr.filter(Predicate.isString))),
      leaves: matcher(pipe(listOf(excludeFiles), Arr.filter(Predicate.isString))),
    })),
  );
  return (file: string): boolean =>
    pipe(
      bans,
      Arr.some(({ covers, leaves }) => covers(file) && !leaves(file)),
    );
});

/** @hime5 msch.test.banned-files.bans-replaced-tools */
const bansTheFilesOfReplacedTools = Effect.gen(function* bansTheFilesOfReplacedTools() {
  const isBanned = yield* isBannedWith(Option.none());

  expect(
    pipe(
      BANNED,
      Arr.filter((file) => !isBanned(file)),
    ),
  ).toStrictEqual([]);
  expect(pipe(KEPT, Arr.filter(isBanned))).toStrictEqual([]);
});

/** @hime5 msch.test.banned-files.keeps-dotnet-style */
const keepsDotnetStyle = Effect.gen(function* keepsDotnetStyle() {
  const isBanned = yield* isBannedWith(
    Option.some({
      lint: {
        oracles: [],
        publicEntries: [],
        deployEntries: [],
        siteEntries: [],
        launchedEntries: [],
        alchemyRuntimeClasses: [],
        mods: [],
      },
      members: ["apps/mods", "apps/web"],
      plugins: [],
      packagedPlugins: [],
      crates: [],
      ignoredDirectories: [],
      testProjects: [],
      tasks: { verify: [], test: [], native: [] },
      ploverPlugin: Option.none(),
      indexSkill: Option.none(),
      files: ["apps/mods/.editorconfig", "apps/mods/src/mods.csproj", "apps/web/.editorconfig"],
      fallow: [],
    }),
  );

  expect(isBanned("apps/mods/.editorconfig")).toBe(false);
  expect(isBanned("apps/web/.editorconfig")).toBe(true);
});

layer(nodeServicesLayer)("files of the tools that msch replaced", (it) => {
  it.effect(
    "bans the settings of each tool that msch replaced, and no file that msch reads",
    () => bansTheFilesOfReplacedTools,
  );

  it.effect(
    "keeps the style file that a .NET build reads for the projects below it",
    () => keepsDotnetStyle,
  );
});
