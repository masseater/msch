import { MARKDOWN_EXTENSION } from "@r_masseater/glossary";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, String as Str, pipe } from "effect";
import { extname } from "pathe";

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.root-docs.rule */
const RULE: RuleName = "root-docs";

/** @hime5 msch.root-docs.separator */
const SEPARATOR = "/";

/** @hime5 msch.root-docs.file-start */
const FILE_START = 1;

/** @hime5 msch.root-docs.markdown-extensions */
const MARKDOWN_EXTENSIONS: ReadonlySet<string> = new Set([MARKDOWN_EXTENSION, ".mdx", ".markdown"]);

/** @hime5 msch.root-docs.allowed-stems */
const ALLOWED_STEMS = new Set([
  "readme",
  "agents",
  "claude",
  "architecture",
  "design",
  "changelog",
  "license",
  "notice",
]);

/** @hime5 msch.root-docs.message */
const MESSAGE =
  "is a hand-written document outside the places documents belong. Hand-written text goes only in the root README.md, AGENTS.md, CLAUDE.md, ARCHITECTURE.md and DESIGN.md, and under docs/. Move what is still true and not already told by the code into one of them, and delete this file.";

/** @hime5 msch.root-docs.start */
const START = 0;

const isAllowedRootDoc = (name: string, extension: string): boolean => {
  const stem = Str.toLowerCase(Str.slice(START, -extension.length)(name));
  return ALLOWED_STEMS.has(stem) || Str.startsWith("readme.")(stem);
};

const isStrayRootDoc = (name: string): boolean => {
  if (Str.includes(SEPARATOR)(name)) {
    return false;
  }
  const extension = Str.toLowerCase(extname(name));
  return MARKDOWN_EXTENSIONS.has(extension) && !isAllowedRootDoc(name, extension);
};

/** @internal */
export const checkRootDocs = Effect.fn(function* checkRootDocs(root: string) {
  const files = yield* RepositoryFiles;
  const names = yield* files.listedFiles(root);
  return pipe(
    names,
    Arr.filter(isStrayRootDoc),
    Arr.map((name): Problem => ({
      file: files.join(root, name),
      line: FILE_START,
      column: FILE_START,
      rule: RULE,
      message: `${name} ${MESSAGE}`,
    })),
  );
});
