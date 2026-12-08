import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, pipe } from "effect";

/**
 * Rule reported for a license file found beside a skill definition.
 * @hime5 msch.skill-files.rule
 */
const RULE: RuleName = "skill-file";

/**
 * Matches the definition file of a skill anywhere in the repository.
 * @hime5 msch.skill-files.skill-file
 */
const SKILL_FILE = /(?:^|\/)SKILL\.md$/u;

/**
 * Matches skills installed into agent folders, which come from elsewhere and are not checked.
 * @hime5 msch.skill-files.installed
 */
const INSTALLED = /(?:^|\/)\.(?:agents|claude|codex)\/skills\//u;

/**
 * Matches test fixture paths, whose skills are sample data and are not checked.
 * @hime5 msch.skill-files.fixture
 */
const FIXTURE = /(?:^|\/)fixtures\//u;

/**
 * Matches a license file name in either spelling, with or without an extension.
 * @hime5 msch.skill-files.license-file
 */
const LICENSE_FILE = /^LICEN[CS]E(?:\.[^/]+)?$/iu;

/**
 * First line and column, where a finding about a whole file points.
 * @hime5 msch.skill-files.first
 */
const FIRST = 1;

/** Reports each license file in the same directory as a given skill definition. */
const licensesIn =
  (root: string, listed: readonly string[], files: RepositoryFiles["Service"]) =>
  (name: string): readonly Problem[] => {
    const directory = files.dirname(name);
    return pipe(
      listed,
      Arr.filter((entry) => files.dirname(entry) === directory),
      Arr.filter((entry) => LICENSE_FILE.test(files.basename(entry))),
      Arr.map((entry): Problem => ({
        file: files.join(root, entry),
        line: FIRST,
        column: FIRST,
        rule: RULE,
        message:
          "is a license file inside a skill. Skills here carry neither a license field nor a LICENSE file. Delete it.",
      })),
    );
  };

/**
 * Finds the repository's own skills and reports any license file shipped inside them, since skills
 * here carry none.
 * @internal
 */
export const checkSkillFiles = Effect.fn("checkSkillFiles")(function* checkSkillFiles(
  root: string,
) {
  const files = yield* RepositoryFiles;
  const listed = yield* files.listedFiles(root);
  return pipe(
    listed,
    Arr.filter((name) => SKILL_FILE.test(name) && !INSTALLED.test(name) && !FIXTURE.test(name)),
    Arr.flatMap(licensesIn(root, listed, files)),
  );
});
