import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, pipe } from "effect";

/** @hime5 msch.skill-files.rule Rule reported for a license file found beside a skill definition. */
const RULE: RuleName = "skill-file";

/** @hime5 msch.skill-files.skill-file Matches the definition file of a skill anywhere in the repository. */
const SKILL_FILE = /(?:^|\/)SKILL\.md$/u;

/** @hime5 msch.skill-files.installed Matches skills installed into agent folders, which come from elsewhere and are not checked. */
const INSTALLED = /(?:^|\/)\.(?:agents|claude|codex)\/skills\//u;

/** @hime5 msch.skill-files.fixture Matches test fixture paths, whose skills are sample data and are not checked. */
const FIXTURE = /(?:^|\/)fixtures\//u;

/** @hime5 msch.skill-files.license-file Matches a license file name in either spelling, with or without an extension. */
const LICENSE_FILE = /^LICEN[CS]E(?:\.[^/]+)?$/iu;

/** @hime5 msch.skill-files.first First line and column, where a finding about a whole file points. */
const FIRST = 1;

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

/** @internal */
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
