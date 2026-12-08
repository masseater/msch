import { layer } from "@effect/vitest";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkSkillFiles } from "./skill-files.ts";

/** Builds a SKILL.md from frontmatter lines and body lines. */
const skillWith = (frontmatter: readonly string[], body: readonly string[]): string =>
  pipe(["---", ...frontmatter, "---", "", ...body, ""], Arr.join("\n"));

/**
 * Runs the skill files check on a fixture repository and lists its findings as file, line and rule.
 */
const findingsFor = Effect.fn("findingsFor")(function* findingsFor(
  files: Readonly<Record<string, string>>,
) {
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith(files);
  const problems = yield* checkSkillFiles(root);
  return pipe(
    sortProblems(problems),
    Arr.map(
      (problem) =>
        `${repositoryFiles.relative(root, problem.file)}:${String(problem.line)} ${problem.rule}`,
    ),
  );
});

/**
 * Checks that a license file placed inside a skill directory is reported.
 * @hime5 msch.test.skill-files.flags-license-files
 */
const flagsLicenseFiles = Effect.gen(function* flagsLicenseFiles() {
  const findings = yield* findingsFor({
    "skills/titled/SKILL.md": skillWith(
      ["name: titled", "description: Use when titling."],
      ["# titled"],
    ),
    "skills/titled/LICENSE": "MIT\n",
  });

  expect(findings).toStrictEqual(["skills/titled/LICENSE:1 skill-file"]);
});

/**
 * Checks that well-formed skills, installed copies under .agents and test fixtures produce no
 * findings.
 * @hime5 msch.test.skill-files.passes-well-formed-and-installed-skills
 */
const passesWellFormedAndInstalledSkills = Effect.gen(
  function* passesWellFormedAndInstalledSkills() {
    const findings = yield* findingsFor({
      "skills/plain/SKILL.md": skillWith(
        ["name: plain", "description: Use when nothing is wrong."],
        ["# plain", "", "- [`steps`](usecases/steps.md)"],
      ),
      "skills/plain/usecases/steps.md": "# steps\n",
      ".agents/skills/vendor/SKILL.md": skillWith(
        ["name: other", "description: Installed.", "license: MIT"],
        ["# Vendor"],
      ),
      "app/test/fixtures/skills/broken/SKILL.md": skillWith(
        ["name: other", "description: [unclosed bracket"],
        ["# Broken"],
      ),
    });

    expect(findings).toStrictEqual([]);
  },
);

layer(fixtureLayer)("skill files carry no license", (it) => {
  it.effect("flags a license file inside a skill", () => flagsLicenseFiles);

  it.effect(
    "passes well-formed skills, installed copies and test fixtures",
    () => passesWellFormedAndInstalledSkills,
  );
});
