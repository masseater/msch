import { problemInFile } from "@r_masseater/repo-kit/problem";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

import { pluginsIn } from "#/shared/workspace/index.ts";

/** @hime5 msch.skill-structure.rule Rule reported when a distributed skill carries files or notes meant for its maintainers rather than for the model using it. */
const RULE: RuleName = "skill-maintainer-context";

/** @hime5 msch.skill-structure.concurrency How many skill files are read at once while looking for maintainer content. */
const CONCURRENCY = 16;

/** @hime5 msch.skill-structure.markdown-extension Extension of skill documents, the only files searched for maintenance headings. */
const MARKDOWN = ".md";

/** @hime5 msch.skill-structure.project-file Recognizes build project files, such as package.json, tsconfig or a Vite config, which do not belong inside a distributed skill. */
const PROJECT_FILE =
  /(?:^|\/)(?:package\.json|tsconfig[^/]*\.json|vite\.config\.[cm]?[jt]s|vitest\.config\.[cm]?[jt]s)$|\.[jt]sx$/u;

/** @hime5 msch.skill-structure.script-file Recognizes JavaScript and TypeScript scripts, which are checked for writing files next to themselves. */
const SCRIPT_FILE = /\.[cm]?[jt]s$/u;

/** @hime5 msch.skill-structure.test-file Recognizes test files, which are exempt from the self-writing script check. */
const TEST_FILE = /\.(?:test|spec)\.[cm]?[jt]sx?$/u;

/** @hime5 msch.skill-structure.binary-file Recognizes images, PDFs and fonts, whose content is not read as text. */
const BINARY_FILE = /\.(?:png|jpe?g|gif|webp|pdf|woff2?)$/u;

/** @hime5 msch.skill-structure.write-call Recognizes synchronous file-writing calls that a script uses to regenerate the skill's own files. */
const WRITE_CALL = /\b(?:writeFileSync|cpSync|renameSync|appendFileSync|copyFileSync)\(/u;

/** @hime5 msch.skill-structure.maintainer-heading Recognizes a Markdown heading, in Japanese or English, about maintaining or regenerating the skill. */
const MAINTAINER_HEADING =
  /^#{1,6}\s.*(?:メンテナンス|保守|更新手順|再生成|撮り直|maintenance|maintainer|regenerat)/imu;

/** @hime5 msch.skill-structure.reason Explanation appended to every finding: maintainer context loaded with a skill is never read, so it should become a check, hook or task instead. */
const REASON =
  "A distributed skill holds only what the model needs while using it, so loading it does not carry maintainer context. Turn this into something that runs on its own, such as a check, a hook or a task in the repository that owns what the skill describes. A note that only asks to be read before a change is never read.";

const problem = problemInFile(RULE);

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

/** @internal */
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
