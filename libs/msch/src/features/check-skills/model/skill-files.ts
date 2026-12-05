import { Array as Arr, Effect, pipe } from "effect";

import type { Problem, RuleName } from "#/shared/lib/problem.ts";
import { RepositoryFiles } from "#/shared/lib/repository-files.ts";

const RULE: RuleName = "skill-file";
const SKILL_FILE = /(?:^|\/)SKILL\.md$/u;
const INSTALLED = /(?:^|\/)\.(?:agents|claude|codex)\/skills\//u;
const FIXTURE = /(?:^|\/)fixtures\//u;
const LICENSE_FILE = /^LICEN[CS]E(?:\.[^/]+)?$/iu;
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
