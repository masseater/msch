import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkSkillEnumerations } from "./skill-enumerations.ts";

/** Writes a minimal SKILL.md with the given name. */
const skill = (name: string): string =>
  `---\nname: ${name}\ndescription: Use it.\n---\n\n# ${name}\n`;

/**
 * Plugin repository with four skills that documents may enumerate.
 * @hime5 msch.skill-enumerations.test.repository
 */
const REPOSITORY: Readonly<Record<string, string>> = {
  "pnpm-workspace.yaml": "packages:\n  - plugins/*\n",
  "package.json": '{ "name": "example", "private": true }\n',
  "plugins/sample/package.json": '{ "name": "sample", "private": true }\n',
  "plugins/sample/.claude-plugin/plugin.json": '{ "name": "sample" }\n',
  "plugins/sample/skills/alpha-check/SKILL.md": skill("alpha-check"),
  "plugins/sample/skills/beta-check/SKILL.md": skill("beta-check"),
  "plugins/sample/skills/gamma-check/SKILL.md": skill("gamma-check"),
  "plugins/sample/skills/delta-check/SKILL.md": skill("delta-check"),
};

/**
 * Case where a document lists four skills by hand, which the check reports.
 * @hime5 msch.skill-enumerations.test.flags-list
 */
const flagsAHandKeptList = Effect.gen(function* flagsAHandKeptList() {
  const files = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith({
    ...REPOSITORY,
    "docs/guide.md": "Run `alpha-check`、`beta-check`、`gamma-check` and `delta-check`.\n",
    "docs/ok.md": "Run `alpha-check` and `beta-check`.\n",
  });
  const problems = yield* checkSkillEnumerations(root);

  expect(
    pipe(
      problems,
      Arr.map(({ file, line }) => `${files.relative(root, file)}:${String(line)}`),
    ),
  ).toStrictEqual(["docs/guide.md:1"]);
});

layer(fixtureLayer)("skill names are derived, not listed by hand", (it) => {
  it.effect("flags a hand-kept list in a tracked file", () => flagsAHandKeptList);
});
