import { layer } from "@effect/vitest";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { sortProblems } from "#/shared/lib/problem.ts";
import { RepositoryFiles } from "#/shared/lib/repository-files.ts";
import { fixtureLayer, gitRepositoryWith } from "#/shared/lib/repository.test.support.ts";

import { checkSkillFiles } from "./skill-files.ts";

const skillWith = (frontmatter: readonly string[], body: readonly string[]): string =>
  pipe(["---", ...frontmatter, "---", "", ...body, ""], Arr.join("\n"));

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
