import { problemInFile } from "@r_masseater/repo-kit/problem";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

import { pluginsIn } from "#/shared/workspace/index.ts";

/**
 * Rule reported when a distributed skill carries files or notes meant for its maintainers rather
 * than for the model using it.
 * @hime5 msch.skill-structure.rule
 */
const RULE: RuleName = "skill-maintainer-context";

/**
 * How many skill files are read at once while looking for maintainer content.
 * @hime5 msch.skill-structure.concurrency
 */
const CONCURRENCY = 16;

/**
 * Extension of skill documents, the only files searched for maintenance headings.
 * @hime5 msch.skill-structure.markdown-extension
 */
const MARKDOWN = ".md";

/**
 * Recognizes build project files, such as package.json, tsconfig or a Vite config, which do not
 * belong inside a distributed skill.
 * @hime5 msch.skill-structure.project-file
 */
const PROJECT_FILE =
  /(?:^|\/)(?:package\.json|tsconfig[^/]*\.json|vite\.config\.[cm]?[jt]s|vitest\.config\.[cm]?[jt]s)$|\.[jt]sx$/u;

/**
 * Recognizes JavaScript and TypeScript scripts, which are checked for writing files next to
 * themselves.
 * @hime5 msch.skill-structure.script-file
 */
const SCRIPT_FILE = /\.[cm]?[jt]s$/u;

/**
 * Recognizes test files, which are exempt from the self-writing script check.
 * @hime5 msch.skill-structure.test-file
 */
const TEST_FILE = /\.(?:test|spec)\.[cm]?[jt]sx?$/u;

/**
 * Recognizes images, PDFs and fonts, whose content is not read as text.
 * @hime5 msch.skill-structure.binary-file
 */
const BINARY_FILE = /\.(?:png|jpe?g|gif|webp|pdf|woff2?)$/u;

/**
 * Recognizes synchronous file-writing calls that a script uses to regenerate the skill's own files.
 * @hime5 msch.skill-structure.write-call
 */
const WRITE_CALL = /\b(?:writeFileSync|cpSync|renameSync|appendFileSync|copyFileSync)\(/u;

/**
 * Recognizes a Markdown heading, in Japanese or English, about maintaining or regenerating the
 * skill.
 * @hime5 msch.skill-structure.maintainer-heading
 */
const MAINTAINER_HEADING =
  /^#{1,6}\s.*(?:メンテナンス|保守|更新手順|再生成|撮り直|maintenance|maintainer|regenerat)/imu;

/**
 * Explanation appended to every finding: maintainer context loaded with a skill is never read, so
 * it should become a check, hook or task instead.
 * @hime5 msch.skill-structure.reason
 */
const REASON =
  "A distributed skill holds only what the model needs while using it, so loading it does not carry maintainer context. Turn this into something that runs on its own, such as a check, a hook or a task in the repository that owns what the skill describes. A note that only asks to be read before a change is never read.";

/** Builds a finding of the maintainer-context rule for a skill file. */
const problem = problemInFile(RULE);

/** Lists the reasons a skill file looks like maintainer content, judged from its name and text. */
const signalsOf = (file: string, text: string): readonly string[] => [
  ...pipe(
    Option.liftPredicate(
      "a build project file (package.json, tsconfig, vite config or a .tsx source)",
      () => PROJECT_FILE.test(file),
    ),
    Option.toArray,
  ),
  ...pipe(
    Option.liftPredicate(
      "a script that writes files next to itself, which regenerates the skill's own files",
      () =>
        SCRIPT_FILE.test(file) &&
        !TEST_FILE.test(file) &&
        Str.includes("import.meta.dirname")(text) &&
        WRITE_CALL.test(text),
    ),
    Option.toArray,
  ),
  ...pipe(
    Option.liftPredicate(
      "a heading about maintaining, regenerating or updating the skill",
      () => Str.endsWith(MARKDOWN)(file) && MAINTAINER_HEADING.test(text),
    ),
    Option.toArray,
  ),
];

/** Reads one skill file and reports each sign that it holds maintainer content. */
const problemsIn = Effect.fn("problemsIn")(function* problemsIn(file: string) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(file);
  const source = pipe(
    text,
    Option.filter(() => !BINARY_FILE.test(file)),
  );
  return pipe(
    signalsOf(
      files.basename(file),
      Option.getOrElse(source, () => ""),
    ),
    Arr.map((signal): Problem => problem(file, `is ${signal}. ${REASON}`)),
  );
});

/**
 * Checks every file of every plugin skill so that distributed skills hold only what the model needs
 * while using them.
 * @internal
 */
export const checkSkillStructure = Effect.fn("checkSkillStructure")(function* checkSkillStructure(
  root: string,
) {
  const plugins = yield* pluginsIn(root);
  const inside = pipe(
    plugins,
    Arr.flatMap(({ skills }) => skills),
    Arr.flatMap(({ files }) => files),
  );
  const found = yield* Effect.forEach(inside, problemsIn, { concurrency: CONCURRENCY });
  return Arr.flatten(found);
});
