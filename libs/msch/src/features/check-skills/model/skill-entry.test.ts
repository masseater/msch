import { layer } from "@effect/vitest";
import { Array as Arr, Effect, Option, pipe } from "effect";
import { expect } from "vite-plus/test";

import { sortProblems } from "#/shared/lib/problem.ts";
import { RepositoryFiles } from "#/shared/lib/repository-files.ts";
import {
  FixtureFiles,
  fixtureLayer,
  gitRepositoryWith,
} from "#/shared/lib/repository.test.support.ts";

import { checkSkillEntry } from "./skill-entry.ts";

const CONFIG = "vite.config.ts";
const RENOVATE = "renovate.json";
const COMMIT = "0123456789abcdef0123456789abcdef01234567";
const ORIGIN = "https://github.com/example-org/app.git";
const PRESET = /github>[\w.-]+\/[\w.-]+\/\/[\w./-]+\/renovate/u;

const configWith = (sources: readonly string[]): string =>
  pipe(["export default {", "  skills: {", ...sources, "  },", "};", ""], Arr.join("\n"));

const ALL = `    "example-org/skills": { commit: "${COMMIT}", skills: "all" },`;
const NAMED = `    "example-org/skills": { commit: "${COMMIT}", skills: ["vite-plus"] },`;
const OTHER = `    "example/skills": { commit: "${COMMIT}", skills: ["effect-ts"] },`;
const LOCAL = `    "./docs/skills": { skills: "all" },`;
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

const extendsPreset = Effect.gen(function* extendsPreset() {
  const [missing] = yield* findingsFor({ [CONFIG]: configWith([ALL]), [RENOVATE]: "{}\n" });
  const preset = pipe(
    Option.fromNullishOr(PRESET.exec(missing ?? "")),
    Option.map(([found]) => found),
    Option.getOrElse(() => ""),
  );
  return `{ "extends": ["${preset}"] }\n`;
});

const flagsOwnSkillsPickedByName = Effect.gen(function* flagsOwnSkillsPickedByName() {
  const EXTENDS = yield* extendsPreset;
  const named = yield* findingsFor({ [CONFIG]: configWith([NAMED]), [RENOVATE]: EXTENDS });
  const others = yield* findingsFor({ [CONFIG]: configWith([OTHER]), [RENOVATE]: EXTENDS });

  expect([named, others]).toStrictEqual([
    [
      expect.stringMatching(
        /^vite\.config\.ts:3 unlocked-skill picks skills from example-org\/skills by name/u,
      ),
    ],
    [],
  ]);
});

const flagsSourcesRenovateCannotRead = Effect.gen(function* flagsSourcesRenovateCannotRead() {
  const EXTENDS = yield* extendsPreset;
  const hidden = yield* findingsFor({ [CONFIG]: configWith([ALL, HIDDEN]), [RENOVATE]: EXTENDS });
  const noPreset = yield* findingsFor({ [CONFIG]: configWith([ALL]), [RENOVATE]: "{}\n" });

  expect([hidden, noPreset]).toStrictEqual([
    [expect.stringMatching(/^vite\.config\.ts:4 skill-source-visible declares example\/skills/u)],
    [expect.stringMatching(/^renovate\.json:1 skill-source-visible does not extend/u)],
  ]);
});

const passesACompleteSectionAndNoSection = Effect.gen(
  function* passesACompleteSectionAndNoSection() {
    const EXTENDS = yield* extendsPreset;
    const complete = yield* findingsFor({
      [CONFIG]: configWith([ALL, OTHER, LOCAL]),
      [RENOVATE]: EXTENDS,
    });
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

  it.effect(
    "flags sources the Renovate preset cannot read and a missing preset",
    () => flagsSourcesRenovateCannotRead,
  );

  it.effect(
    "passes a complete section and a repository without one",
    () => passesACompleteSectionAndNoSection,
  );
});
