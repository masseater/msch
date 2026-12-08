import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, String as Str, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkSkillStructure } from "./skill-structure.ts";

/**
 * Minimal SKILL.md with a name, a description and a heading.
 * @hime5 msch.test.skill-structure.skill
 */
const SKILL = "---\nname: build\ndescription: Build it.\n---\n\n# build\n";

/**
 * Fixture repository with one Claude Code plugin holding one skill, which each case adds files to.
 * @hime5 msch.test.skill-structure.base-repository
 */
const BASE: Readonly<Record<string, string>> = {
  "pnpm-workspace.yaml": "packages:\n  - plugins/*\n",
  "package.json": '{ "name": "example", "private": true }\n',
  "plugins/sample/package.json": '{ "name": "sample", "private": true }\n',
  "plugins/sample/.claude-plugin/plugin.json": '{ "name": "sample" }\n',
  "plugins/sample/skills/build/SKILL.md": SKILL,
};

/**
 * Runs the skill structure check over the base fixture plus extra files and returns the sorted
 * reported paths.
 */
const findingsFor = Effect.fn("findingsFor")(function* findingsFor(
  extra: Readonly<Record<string, string>>,
) {
  const files = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith({ ...BASE, ...extra });
  const problems = yield* checkSkillStructure(root);
  return Arr.sort(
    pipe(
      problems,
      Arr.map(({ file }) => files.relative(root, file)),
    ),
    Str.Order,
  );
});

/**
 * Checks that build configs, preview sources, scripts writing next to themselves and maintenance
 * use cases inside a skill are reported.
 * @hime5 msch.test.skill-structure.flags-maintainer-context
 */
const flagsMaintainerContext = Effect.gen(function* flagsMaintainerContext() {
  const found = yield* findingsFor({
    "plugins/sample/skills/build/scripts/vite.config.ts": "export default {};\n",
    "plugins/sample/skills/build/scripts/main.tsx": "export {};\n",
    "plugins/sample/skills/build/scripts/capture.ts":
      'const out = path.resolve(import.meta.dirname, "assets");\nwriteFileSync(out, "");\n',
    "plugins/sample/skills/build/usecases/retake.md": "# スクリーンショットを撮り直す\n",
  });

  expect(found).toStrictEqual([
    "plugins/sample/skills/build/scripts/capture.ts",
    "plugins/sample/skills/build/scripts/main.tsx",
    "plugins/sample/skills/build/scripts/vite.config.ts",
    "plugins/sample/skills/build/usecases/retake.md",
  ]);
});

/**
 * Checks that scripts taking their output path as an argument, tests, use cases and plugin-level
 * notes raise nothing.
 * @hime5 msch.test.skill-structure.passes-consumer-files
 */
const passesConsumerFiles = Effect.gen(function* passesConsumerFiles() {
  const found = yield* findingsFor({
    "plugins/sample/skills/build/scripts/build.ts":
      'const [out] = process.argv.slice(2);\nwriteFileSync(out, "");\n',
    "plugins/sample/skills/build/scripts/read.ts":
      'readFileSync(path.join(import.meta.dirname, "theme.css"), "utf8");\n',
    "plugins/sample/skills/build/scripts/build.test.ts":
      'const work = path.join(import.meta.dirname, "x");\nwriteFileSync(work, "");\n',
    "plugins/sample/skills/build/usecases/run.md": "# 実行する\n\n## ルール\n",
    "plugins/sample/README.md": "# sample\n\n## メンテナンス\n",
  });

  expect(found).toStrictEqual([]);
});

layer(fixtureLayer)("skill directories hold only what the model needs", (it) => {
  it.effect("flags maintainer context inside a skill", () => flagsMaintainerContext);

  it.effect("passes files a skill's user needs", () => passesConsumerFiles);
});
