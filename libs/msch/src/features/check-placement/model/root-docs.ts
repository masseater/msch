import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, String as Str, pipe } from "effect";

/** @hime5 msch.root-docs.rule */
const RULE: RuleName = "root-docs";

/** @hime5 msch.root-docs.separator */
const SEPARATOR = "/";

/** @hime5 msch.root-docs.first */
const FIRST = 1;

/** @hime5 msch.root-docs.markdown */
const MARKDOWN = /\.(?:md|mdx|markdown)$/iu;

/** @hime5 msch.root-docs.allowed */
const ALLOWED =
  /^(?:README(?:\.[^/]+)?|AGENTS|CLAUDE|ARCHITECTURE|DESIGN|CHANGELOG|LICENSE|NOTICE)\.(?:md|mdx|markdown)$/iu;

/** @hime5 msch.root-docs.message */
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
