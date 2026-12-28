import { layer as nodeServicesLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Layer, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkPublishedSkills } from "./published-skills.ts";

/** @hime5 msch.test.published-skills.skill-file */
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

const evalOf = (skill: string, directory = "libs/kit"): Readonly<Record<string, string>> => ({
  [`${directory}/skills/${skill}/evals/new-check/prompt.md`]: "Add a check to the kit.\n",
  [`${directory}/skills/${skill}/evals/new-check/graders/runs.md`]:
    "---\ntype: llm\n---\n\nThe check runs.\n",
});

const findingsFor = Effect.fn(function* findingsFor(files: Readonly<Record<string, string>>) {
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

/** @hime5 msch.test.published-skills.flags-missing-skills */
const flagsPublishedPackagesWithoutSkills = Effect.gen(
  function* flagsPublishedPackagesWithoutSkills() {
    const findings = yield* findingsFor({
      "libs/bare/package.json": '{ "name": "bare", "files": ["dist"] }',
      "libs/private/package.json": '{ "name": "private", "private": true }',
    });

    expect(findings).toStrictEqual([
      expect.stringContaining("libs/bare/package.json is published without agent skills"),
    ]);
  },
);

/** @hime5 msch.test.published-skills.flags-unshipped */
const flagsUnshippedSkills = Effect.gen(function* flagsUnshippedSkills() {
  const findings = yield* findingsFor({
    "libs/kit/package.json": '{ "name": "kit", "files": ["dist"] }',
    "libs/kit/skills/run-checks/SKILL.md": SKILL,
    ...evalOf("run-checks"),
  });

  expect(findings).toStrictEqual([
    expect.stringContaining("lacks the tanstack-intent keyword"),
    expect.stringContaining("leaves skills/run-checks out of files"),
  ]);
});

/** @hime5 msch.test.published-skills.passes-shipped */
const passesShippedSkills = Effect.gen(function* passesShippedSkills() {
  const findings = yield* findingsFor({
    "libs/kit/package.json":
      '{ "name": "kit", "keywords": ["tanstack-intent"], "files": ["dist", "skills/run-checks"] }',
    "libs/kit/skills/run-checks/SKILL.md": SKILL,
    ...evalOf("run-checks"),
  });

  expect(findings).toStrictEqual([]);
});

/** @hime5 msch.test.published-skills.flags-unapproved */
const flagsUnapprovedSkills = Effect.gen(function* flagsUnapprovedSkills() {
  const findings = yield* findingsFor({
    "libs/tool/package.json":
      '{ "name": "tool", "keywords": ["tanstack-intent"], "files": ["dist", "skills"] }',
    "libs/tool/skills/run-checks/SKILL.md": SKILL,
    ...evalOf("run-checks", "libs/tool"),
  });

  expect(findings).toStrictEqual([
    expect.stringContaining("is not in the permissions of pnpm-workspace.yaml"),
  ]);
});

/** @hime5 msch.test.published-skills.flags-invalid */
const flagsInvalidSkills = Effect.gen(function* flagsInvalidSkills() {
  const findings = yield* findingsFor({
    "libs/kit/package.json": '{ "name": "kit", "keywords": ["tanstack-intent"] }',
    "libs/kit/skills/run-checks/SKILL.md": "# run-checks\n",
    ...evalOf("run-checks"),
  });

  expect(findings).toStrictEqual([
    expect.stringContaining("libs/kit/skills fails intent validate"),
  ]);
});

/** @hime5 msch.test.published-skills.shipped-kit */
const SHIPPED_KIT =
  '{ "name": "kit", "keywords": ["tanstack-intent"], "files": ["dist", "skills/run-checks"] }';

/** @hime5 msch.test.published-skills.flags-separate-tasks */
const flagsSeparateTasks = Effect.gen(function* flagsSeparateTasks() {
  const findings = yield* findingsFor({
    "libs/kit/package.json": SHIPPED_KIT,
    "libs/kit/skills/run-checks/SKILL.md": SKILL,
    "libs/kit/tests/skills/run-checks/task.md": "Add a check to the kit.\n",
  });

  expect(findings).toStrictEqual([
    expect.stringContaining("has no eval for the skill run-checks"),
    expect.stringContaining("keeps the tasks of its skills in tests/skills"),
  ]);
});

/** @hime5 msch.test.published-skills.flags-ungraded-evals */
const flagsUngradedEvals = Effect.gen(function* flagsUngradedEvals() {
  const findings = yield* findingsFor({
    "libs/kit/package.json": SHIPPED_KIT,
    "libs/kit/skills/run-checks/SKILL.md": SKILL,
    ...evalOf("run-checks"),
    "libs/kit/skills/run-checks/evals/staged/prompt.md": "Check only the staged files.\n",
    "libs/kit/skills/run-checks/evals/staged/graders/notes.txt": "Not a markdown grader.\n",
  });

  expect(findings).toStrictEqual([
    expect.stringContaining("has the eval skills/run-checks/evals/staged without a grader"),
  ]);
});

/** @hime5 msch.test.published-skills.passes-shipped-links */
const passesShippedLinks = Effect.gen(function* passesShippedLinks() {
  const findings = yield* findingsFor({
    "libs/kit/package.json":
      '{ "name": "kit", "keywords": ["tanstack-intent"], "files": ["dist", "skills/run-checks", "src/vite.d.ts"] }',
    "libs/kit/src/vite.d.ts": "export interface Config {}\n",
    "libs/kit/skills/run-checks/SKILL.md": Arr.join("\n")([
      SKILL,
      "| Doc | Target |",
      "| --- | --- |",
      "| Types | [vite.d.ts](../../src/vite.d.ts) |",
      "| Ref | [guide][guide-ref] |",
      "",
      "[guide-ref]: ./guide.md",
      "",
    ]),
    "libs/kit/skills/run-checks/guide.md": "# Guide\n",
    ...evalOf("run-checks"),
  });

  expect(findings).toStrictEqual([]);
});

/** @hime5 msch.test.published-skills.flags-links-that-npm-lacks */
const flagsLinksThatNpmLacks = Effect.gen(function* flagsLinksThatNpmLacks() {
  const findings = yield* findingsFor({
    "libs/kit/package.json": SHIPPED_KIT,
    "libs/kit/src/internal.ts": "export const internal = 1;\n",
    "libs/kit/skills/run-checks/SKILL.md": Arr.join("\n")([
      SKILL,
      "- > | [internal](../../src/internal.ts) |",
      "- [sources](../../src)",
      "- [other package](../../../other/README.md)",
      "- [missing][missing-ref]",
      "",
      "[missing-ref]: ./missing.md",
      "",
    ]),
    ...evalOf("run-checks"),
  });

  expect(findings).toStrictEqual([
    expect.stringContaining("Link target is outside the package: ../../../other/README.md"),
    expect.stringContaining(
      "libs/kit/skills/run-checks/SKILL.md links the folder ../../src, which package.json files leaves out",
    ),
    expect.stringContaining(
      "libs/kit/skills/run-checks/SKILL.md links ../../../other/README.md, which lies outside the package",
    ),
    expect.stringContaining(
      "libs/kit/skills/run-checks/SKILL.md links ./missing.md, which does not exist",
    ),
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

    it.effect("flags skill tasks kept away from their skill", () => flagsSeparateTasks);

    it.effect("flags an eval without a grader", () => flagsUngradedEvals);

    it.effect(
      "passes nested links in tables and reference definitions that point to shipped files",
      () => passesShippedLinks,
    );

    it.effect(
      "flags links that npm lacks and lets a link ship its file",
      () => flagsLinksThatNpmLacks,
    );
  },
);
