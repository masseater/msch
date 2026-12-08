import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, String as Str, pipe } from "effect";

/**
 * Finding name for hand-written markdown at the root outside the permitted documents.
 * @hime5 msch.root-docs.rule
 */
const RULE: RuleName = "root-docs";

/**
 * Path delimiter whose absence marks a file as sitting at the root.
 * @hime5 msch.root-docs.separator
 */
const SEPARATOR = "/";

/**
 * Line and column where a whole-file finding is reported.
 * @hime5 msch.root-docs.first
 */
const FIRST = 1;

/**
 * Matches markdown file extensions.
 * @hime5 msch.root-docs.markdown
 */
const MARKDOWN = /\.(?:md|mdx|markdown)$/iu;

/**
 * Matches the root markdown files allowed to exist, such as the readme, agent docs, changelog and
 * license.
 * @hime5 msch.root-docs.allowed
 */
const ALLOWED =
  /^(?:README(?:\.[^/]+)?|AGENTS|CLAUDE|ARCHITECTURE|DESIGN|CHANGELOG|LICENSE|NOTICE)\.(?:md|mdx|markdown)$/iu;

/**
 * Explanation telling the author to fold a stray root document into the permitted ones and delete
 * it.
 * @hime5 msch.root-docs.message
 */
const MESSAGE =
  "is a hand-written document outside the places documents belong. Hand-written text goes only in the root README.md, AGENTS.md, CLAUDE.md, ARCHITECTURE.md and DESIGN.md, and under docs/. Move what is still true and not already told by the code into one of them, and delete this file.";

/** Tells whether a path is a root markdown file outside the permitted set. */
const isStrayRootDoc = (name: string): boolean =>
  !Str.includes(SEPARATOR)(name) && MARKDOWN.test(name) && !ALLOWED.test(name);

/**
 * Reports hand-written markdown at the root that is not one of the permitted documents.
 * @internal
 */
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
