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

import { defaultSkills } from "#/default-skills.ts";

import { checkSkillEntry } from "./skill-entry.ts";

/** @hime5 msch.test.skill-entry.config */
const CONFIG = "vite.config.ts";

/** @hime5 msch.test.skill-entry.commit */
const COMMIT = "0123456789abcdef0123456789abcdef01234567";

/** @hime5 msch.test.skill-entry.origin */
const ORIGIN = "https://github.com/example-org/app.git";

const configWith = (sources: readonly string[]): string =>
  pipe(["export default {", "  skills: {", ...sources, "  },", "};", ""], Arr.join("\n"));

/** @hime5 msch.test.skill-entry.all */
const ALL = `    "example-org/skills": { commit: "${COMMIT}", skills: "all" },`;

/** @hime5 msch.test.skill-entry.named */
const NAMED = `    "example-org/skills": { commit: "${COMMIT}", skills: ["vite-plus"] },`;

/** @hime5 msch.test.skill-entry.other */
const OTHER = `    "example/skills": { commit: "${COMMIT}", skills: ["effect-ts"] },`;

/** @hime5 msch.test.skill-entry.local */
const LOCAL = `    "./docs/skills": { skills: "all" },`;

/** @hime5 msch.test.skill-entry.hidden */
const HIDDEN = `    "example/skills": { skills: ["effect-ts"], commit: "${COMMIT}" },`;

const findingsFor = Effect.fn(function* findingsFor(files: Readonly<Record<string, string>>) {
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

/** @hime5 msch.test.skill-entry.flags-own-skills-picked-by-name */
const flagsOwnSkillsPickedByName = Effect.gen(function* flagsOwnSkillsPickedByName() {
  const named = yield* findingsFor({ [CONFIG]: configWith([NAMED]) });
  const others = yield* findingsFor({ [CONFIG]: configWith([OTHER]) });

  expect([named, others]).toStrictEqual([
    [
      expect.stringContaining(
        "vite.config.ts:3 unlocked-skill picks skills from example-org/skills by name",
      ),
    ],
    [],
  ]);
});

/** @hime5 msch.test.skill-entry.flags-sources-renovate-cannot-read */
const flagsSourcesRenovateCannotRead = Effect.gen(function* flagsSourcesRenovateCannotRead() {
  const hidden = yield* findingsFor({ [CONFIG]: configWith([ALL, HIDDEN]) });

  expect(hidden).toStrictEqual([
    expect.stringContaining("vite.config.ts:4 skill-source-visible declares example/skills"),
  ]);
});

/** @hime5 msch.test.skill-entry.effect-skills */
const EFFECT_SKILLS = "Effect-TS/skills";

const handedOut = (commit: string): string =>
  `const source = { commit: "${commit}", skills: ["effect-ts"] };\nexport default { skills: { "${EFFECT_SKILLS}": source } };\n`;

/** @hime5 msch.test.skill-entry.passes-sources-of-msch */
const passesSourcesMschHandsOut = Effect.gen(function* passesSourcesMschHandsOut() {
  const { commit } = defaultSkills()[EFFECT_SKILLS];
  const same = yield* findingsFor({ [CONFIG]: handedOut(commit) });
  const other = yield* findingsFor({ [CONFIG]: handedOut(COMMIT) });

  expect([same, other]).toStrictEqual([
    [],
    [expect.stringContaining(`skill-source-visible declares ${EFFECT_SKILLS}`)],
  ]);
});

/** @hime5 msch.test.skill-entry.passes-complete-and-missing-section */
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
    "passes a source at the commit msch hands out, which Renovate raises in msch, and flags another commit it cannot read",
    () => passesSourcesMschHandsOut,
  );

  it.effect(
    "passes a complete section and a repository without one",
    () => passesACompleteSectionAndNoSection,
  );
});
