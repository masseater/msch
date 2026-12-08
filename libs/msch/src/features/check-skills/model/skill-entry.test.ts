import { layer } from "@effect/vitest";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import {
  FixtureFiles,
  fixtureLayer,
  gitRepositoryWith,
} from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkSkillEntry } from "./skill-entry.ts";

/** @hime5 msch.test.skill-entry.config Config file the skills section is written to in each fixture repository. */
const CONFIG = "vite.config.ts";

/** @hime5 msch.test.skill-entry.commit Full commit sha that locks every remote skill source in the fixtures. */
const COMMIT = "0123456789abcdef0123456789abcdef01234567";

/** @hime5 msch.test.skill-entry.origin Git remote of the fixture repository, whose owner decides which skill sources count as its own. */
const ORIGIN = "https://github.com/example-org/app.git";

const configWith = (sources: readonly string[]): string =>
  pipe(["export default {", "  skills: {", ...sources, "  },", "};", ""], Arr.join("\n"));

/** @hime5 msch.test.skill-entry.all Source of the repository owner's skills that installs all of them at a locked commit. */
const ALL = `    "example-org/skills": { commit: "${COMMIT}", skills: "all" },`;

/** @hime5 msch.test.skill-entry.named Source of the repository owner's skills that picks one skill by name, which the check flags. */
const NAMED = `    "example-org/skills": { commit: "${COMMIT}", skills: ["vite-plus"] },`;

/** @hime5 msch.test.skill-entry.other Source of another owner's skills picked by name, which is allowed. */
const OTHER = `    "example/skills": { commit: "${COMMIT}", skills: ["effect-ts"] },`;

/** @hime5 msch.test.skill-entry.local Local folder of skills, which needs no commit. */
const LOCAL = `    "./docs/skills": { skills: "all" },`;

/** @hime5 msch.test.skill-entry.hidden Source written with the commit after the skills list, an order the Renovate preset cannot read. */
const HIDDEN = `    "example/skills": { skills: ["effect-ts"], commit: "${COMMIT}" },`;

const findingsFor = Effect.fn("findingsFor")(function* findingsFor(
  files: Readonly<Record<string, string>>,
) {
  const repositoryFiles = yield* RepositoryFiles;
  const fixtures = yield* FixtureFiles;
  const root = yield* gitRepositoryWith(files);
  yield* fixtures.setOrigin(root, ORIGIN);
  const problems = yield* checkSkillEntry(root);
  return pipe(
    sortProblems(problems),
    Arr.map(
      (problem) =>
        `${repositoryFiles.relative(root, problem.file)}:${String(problem.line)} ${problem.rule} ${problem.message}`,
    ),
  );
});

/** @hime5 msch.test.skill-entry.flags-own-skills-picked-by-name Checks that skills picked by name from a repository of the same owner are flagged while another owner's are not. */
const flagsOwnSkillsPickedByName = Effect.gen(function* flagsOwnSkillsPickedByName() {
  const named = yield* findingsFor({ [CONFIG]: configWith([NAMED]) });
  const others = yield* findingsFor({ [CONFIG]: configWith([OTHER]) });

  expect([named, others]).toStrictEqual([
    [
      expect.stringMatching(
        /^vite\.config\.ts:3 unlocked-skill picks skills from example-org\/skills by name/u,
      ),
    ],
    [],
  ]);
});

/** @hime5 msch.test.skill-entry.flags-sources-renovate-cannot-read Checks that a source whose fields are in an order Renovate cannot read is reported as not visible. */
const flagsSourcesRenovateCannotRead = Effect.gen(function* flagsSourcesRenovateCannotRead() {
  const hidden = yield* findingsFor({ [CONFIG]: configWith([ALL, HIDDEN]) });

  expect(hidden).toStrictEqual([
    expect.stringMatching(/^vite\.config\.ts:4 skill-source-visible declares example\/skills/u),
  ]);
});

/** @hime5 msch.test.skill-entry.passes-complete-and-missing-section Checks that a well-formed skills section, a config without one and a repository without a config all pass. */
const passesACompleteSectionAndNoSection = Effect.gen(
  function* passesACompleteSectionAndNoSection() {
    const complete = yield* findingsFor({ [CONFIG]: configWith([ALL, OTHER, LOCAL]) });
    const noSection = yield* findingsFor({ [CONFIG]: "export default {};\n" });
    const noConfig = yield* findingsFor({ "README.md": "# x\n" });

    expect([complete, noSection, noConfig]).toStrictEqual([[], [], []]);
  },
);

layer(fixtureLayer)("the skills section in vite.config.ts", (it) => {
  it.effect(
    "flags skills picked by name from a repository of the same owner",
    () => flagsOwnSkillsPickedByName,
  );

  it.effect("flags sources the Renovate preset cannot read", () => flagsSourcesRenovateCannotRead);

  it.effect(
    "passes a complete section and a repository without one",
    () => passesACompleteSectionAndNoSection,
  );
});
