import { layer as nodeServicesLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Layer, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkPublishedSkills } from "./published-skills.ts";

/** @hime5 msch.test.published-skills.skill-file Valid agent skill file used as the skill a package ships. */
const SKILL = Arr.join("\n")([
  "---",
  "name: run-checks",
  "description: Use when running the checks of this package.",
  "---",
  "",
  "# run-checks",
  "",
  "Run the checks.",
  "",
]);

const findingsFor = Effect.fn("findingsFor")(function* findingsFor(
  files: Readonly<Record<string, string>>,
) {
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith({
    "pnpm-workspace.yaml": "packages:\n  - libs/*\npermissions:\n  kit:\n    skills: true\n",
    "package.json": '{ "name": "repo", "private": true }',
    ...files,
  });
  const problems = yield* checkPublishedSkills(root);
  return pipe(
    sortProblems(problems),
    Arr.map((problem) => `${repositoryFiles.relative(root, problem.file)} ${problem.message}`),
  );
});

/** @hime5 msch.test.published-skills.flags-missing-skills Checks that a public package without skills is flagged while a private one is not. */
const flagsPublishedPackagesWithoutSkills = Effect.gen(
  function* flagsPublishedPackagesWithoutSkills() {
    const findings = yield* findingsFor({
      "libs/bare/package.json": '{ "name": "bare", "files": ["dist"] }',
      "libs/private/package.json": '{ "name": "private", "private": true }',
    });

    expect(findings).toStrictEqual([
      expect.stringMatching(/^libs\/bare\/package\.json is published without agent skills/u),
    ]);
  },
);

/** @hime5 msch.test.published-skills.flags-unshipped Checks that skills missing the intent keyword or left out of files are flagged. */
const flagsUnshippedSkills = Effect.gen(function* flagsUnshippedSkills() {
  const findings = yield* findingsFor({
    "libs/kit/package.json": '{ "name": "kit", "files": ["dist"] }',
    "libs/kit/skills/run-checks/SKILL.md": SKILL,
  });

  expect(findings).toStrictEqual([
    expect.stringContaining("lacks the tanstack-intent keyword"),
    expect.stringContaining("leaves skills/run-checks out of files"),
  ]);
});

/** @hime5 msch.test.published-skills.passes-shipped Checks that skills listed in files with the intent keyword pass. */
const passesShippedSkills = Effect.gen(function* passesShippedSkills() {
  const findings = yield* findingsFor({
    "libs/kit/package.json":
      '{ "name": "kit", "keywords": ["tanstack-intent"], "files": ["dist", "skills/run-checks"] }',
    "libs/kit/skills/run-checks/SKILL.md": SKILL,
  });

  expect(findings).toStrictEqual([]);
});

/** @hime5 msch.test.published-skills.flags-unapproved Checks that a package missing from the workspace permissions may not ship skills. */
const flagsUnapprovedSkills = Effect.gen(function* flagsUnapprovedSkills() {
  const findings = yield* findingsFor({
    "libs/tool/package.json":
      '{ "name": "tool", "keywords": ["tanstack-intent"], "files": ["dist", "skills"] }',
    "libs/tool/skills/run-checks/SKILL.md": SKILL,
  });

  expect(findings).toStrictEqual([
    expect.stringContaining("is not in the permissions of pnpm-workspace.yaml"),
  ]);
});

/** @hime5 msch.test.published-skills.flags-invalid Checks that a skill that intent validate rejects is flagged. */
const flagsInvalidSkills = Effect.gen(function* flagsInvalidSkills() {
  const findings = yield* findingsFor({
    "libs/kit/package.json": '{ "name": "kit", "keywords": ["tanstack-intent"] }',
    "libs/kit/skills/run-checks/SKILL.md": "# run-checks\n",
  });

  expect(findings).toStrictEqual([
    expect.stringMatching(/^libs\/kit\/skills fails intent validate/u),
  ]);
});

layer(Layer.merge(fixtureLayer, nodeServicesLayer))(
  "published packages ship agent skills",
  (it) => {
    it.effect(
      "flags a published package without skills",
      () => flagsPublishedPackagesWithoutSkills,
    );

    it.effect("flags skills that the package does not publish", () => flagsUnshippedSkills);

    it.effect("passes skills that the package publishes", () => passesShippedSkills);

    it.effect(
      "flags skills that pnpm-workspace.yaml does not approve",
      () => flagsUnapprovedSkills,
    );

    it.effect("flags skills that intent validate rejects", () => flagsInvalidSkills);
  },
);
