import { SKILL_FILE } from "@r_masseater/glossary";
import { baseName, segments } from "@r_masseater/quinvaro";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, String as Str, pipe } from "effect";

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.skill-files.rule */
const RULE: RuleName = "skill-file";

/** @hime5 msch.skill-files.installed-roots */
const INSTALLED_ROOTS = new Set([".agents", ".claude", ".codex"]);

/** @hime5 msch.skill-files.skills-segment */
const SKILLS_SEGMENT = "skills";

/** @hime5 msch.skill-files.fixture */
const FIXTURE = "fixtures";

/** @hime5 msch.skill-files.start */
const START = 0;

/** @hime5 msch.skill-files.step */
const STEP = 1;

/** @hime5 msch.skill-files.file-start */
const FILE_START = 1;

const isInstalledSkill = (name: string): boolean => {
  const parts = segments(name);
  for (let index = START; index + STEP < parts.length; index += STEP) {
    if (INSTALLED_ROOTS.has(parts[index] ?? "") && parts[index + STEP] === SKILLS_SEGMENT) {
      return true;
    }
  }
  return false;
};

const isFixture = (name: string): boolean => Arr.contains(segments(name), FIXTURE);

const isLicenseFile = (base: string): boolean => {
  const lower = Str.toLowerCase(base);
  return (
    lower === "license" ||
    lower === "licence" ||
    Str.startsWith("license.")(lower) ||
    Str.startsWith("licence.")(lower)
  );
};

const licensesIn =
  (root: string, listed: readonly string[], files: RepositoryFiles["Service"]) =>
  (name: string): readonly Problem[] => {
    const directory = files.dirname(name);
    return pipe(
      listed,
      Arr.filter((entry) => files.dirname(entry) === directory),
      Arr.filter((entry) => isLicenseFile(files.basename(entry))),
      Arr.map((entry): Problem => ({
        file: files.join(root, entry),
        line: FILE_START,
        column: FILE_START,
        rule: RULE,
        message:
          "is a license file inside a skill. Skills here carry neither a license field nor a LICENSE file. Delete it.",
      })),
    );
  };

/** @internal */
export const checkSkillFiles = Effect.fn(function* checkSkillFiles(root: string) {
  const files = yield* RepositoryFiles;
  const listed = yield* files.listedFiles(root);
  return pipe(
    listed,
    Arr.filter(
      (name) => baseName(name) === SKILL_FILE && !isInstalledSkill(name) && !isFixture(name),
    ),
    Arr.flatMap(licensesIn(root, listed, files)),
  );
});
