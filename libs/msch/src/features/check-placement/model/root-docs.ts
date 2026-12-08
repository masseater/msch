import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, String as Str, pipe } from "effect";

/** @hime5 msch.root-docs.rule Finding name for hand-written markdown at the root outside the permitted documents. */
const RULE: RuleName = "root-docs";

/** @hime5 msch.root-docs.separator Path delimiter whose absence marks a file as sitting at the root. */
const SEPARATOR = "/";

/** @hime5 msch.root-docs.first Line and column where a whole-file finding is reported. */
const FIRST = 1;

/** @hime5 msch.root-docs.markdown Matches markdown file extensions. */
const MARKDOWN = /\.(?:md|mdx|markdown)$/iu;

/** @hime5 msch.root-docs.allowed Matches the root markdown files allowed to exist, such as the readme, agent docs, changelog and license. */
const ALLOWED =
  /^(?:README(?:\.[^/]+)?|AGENTS|CLAUDE|ARCHITECTURE|DESIGN|CHANGELOG|LICENSE|NOTICE)\.(?:md|mdx|markdown)$/iu;

/** @hime5 msch.root-docs.message Explanation telling the author to fold a stray root document into the permitted ones and delete it. */
const MESSAGE =
  "is a hand-written document outside the places documents belong. Hand-written text goes only in the root README.md, AGENTS.md, CLAUDE.md, ARCHITECTURE.md and DESIGN.md, and under docs/. Move what is still true and not already told by the code into one of them, and delete this file.";

const isStrayRootDoc = (name: string): boolean =>
  !Str.includes(SEPARATOR)(name) && MARKDOWN.test(name) && !ALLOWED.test(name);

/** @internal */
export const checkRootDocs = Effect.fn("checkRootDocs")(function* checkRootDocs(root: string) {
  const files = yield* RepositoryFiles;
  const names = yield* files.listedFiles(root);
  return pipe(
    names,
    Arr.filter(isStrayRootDoc),
    Arr.map((name): Problem => ({
      file: files.join(root, name),
      line: FIRST,
      column: FIRST,
      rule: RULE,
      message: `${name} ${MESSAGE}`,
    })),
  );
});
