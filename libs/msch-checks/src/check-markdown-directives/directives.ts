import { MARKDOWN_EXTENSION } from "@r_masseater/glossary";
import { gfmDescendants, readGfm } from "@r_masseater/msch-workspace/gfm-markdown";
import { scanText } from "@r_masseater/msch-workspace/scanned-files";
import { problemAtIndex, startOffsetOf } from "@r_masseater/msch-workspace/text-position";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { isComment } from "domhandler";
import { Array as Arr, Effect, Option, Predicate, String as Str, pipe } from "effect";
import { DomUtils, parseDocument } from "htmlparser2";

type Listed = Parameters<typeof scanText>[0][number];

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.directives.rule */
const RULE: RuleName = "markdown-directive";

/** @hime5 msch.directives.start */
const START = 0;

/** @hime5 msch.directives.skipped-directories */
const SKIPPED_DIRECTORIES = [".agents/skills/", "/fixtures/", "/upstream/"];

/** @hime5 msch.directives.skipped-files */
const SKIPPED_FILES = ["CHANGELOG.md", "CLAUDE.md"];

/** @hime5 msch.directives.linter-directives */
const LINTER_DIRECTIVES = pipe(
  ["y8", "markdownlint", "textlint"],
  Arr.flatMap((tool) =>
    pipe(
      ["disable", "enable", "capture", "restore", "configure-file"],
      Arr.flatMap((action) =>
        pipe(
          ["", "-next-line", "-line", "-file"],
          Arr.map((scope) => `${tool}-${action}${scope}`),
        ),
      ),
    ),
  ),
);

/** @hime5 msch.directives.formatter-directives */
const FORMATTER_DIRECTIVES = pipe(
  ["oxfmt", "prettier"],
  Arr.flatMap((tool) =>
    pipe(
      ["", "-start", "-end"],
      Arr.map((scope) => `${tool}-ignore${scope}`),
    ),
  ),
);

/** @hime5 msch.directives.directive-prefixes */
const DIRECTIVE_PREFIXES: readonly string[] = [...LINTER_DIRECTIVES, ...FORMATTER_DIRECTIVES];

/** @hime5 msch.directives.message */
const MESSAGE =
  "This comment turns a Markdown, text or formatting check off. Checks are not turned off in a repository that uses msch: fix what the check reports, or, when the check itself is wrong, fix the check in msch.";

const isWhitespaceStart = (text: string): boolean =>
  Option.exists(Str.charAt(START)(text), (ch) => Str.isEmpty(Str.trim(ch)));

const isDisableBody = (body: string): boolean => {
  const lower = Str.toLowerCase(Str.trimStart(body));
  return pipe(
    DIRECTIVE_PREFIXES,
    Arr.some((prefix) => {
      if (!Str.startsWith(prefix)(lower)) {
        return false;
      }
      const rest = Str.slice(prefix.length)(lower);
      return Str.isEmpty(rest) || isWhitespaceStart(rest);
    }),
  );
};

const commentOffsetsIn = (htmlValue: string, baseOffset: number): readonly number[] => {
  const document = parseDocument(htmlValue, { withStartIndices: true });
  return pipe(
    DomUtils.filter(isComment, document.children, true),
    Arr.filter((node) => isDisableBody(node.data) && node.startIndex !== null),
    Arr.map((node) => baseOffset + (node.startIndex ?? START)),
  );
};

const collectDirectiveOffsets = (root: unknown): readonly number[] =>
  pipe(
    gfmDescendants(root),
    Arr.flatMap((node) => {
      const { type, value } = node;
      if (type === "html" && Predicate.isString(value)) {
        return commentOffsetsIn(value, startOffsetOf(node));
      }
      return [];
    }),
  );

const problemsIn = (file: string, source: string): readonly Problem[] =>
  pipe(
    collectDirectiveOffsets(readGfm(source)),
    Arr.map((offset) => problemAtIndex(RULE)(file, source)(offset, MESSAGE)),
  );

const isChecked = (name: string): boolean =>
  Str.endsWith(MARKDOWN_EXTENSION)(name) &&
  !pipe(
    SKIPPED_DIRECTORIES,
    Arr.some((directory) => Str.includes(directory)(`/${name}`)),
  ) &&
  !pipe(
    SKIPPED_FILES,
    Arr.some((skipped) => name === skipped || Str.endsWith(`/${skipped}`)(name)),
  );

/** @internal */
export const checkMarkdownDirectives = Effect.fn(function* checkMarkdownDirectives(root: string) {
  const files = yield* RepositoryFiles;
  const names = yield* files.listedFiles(root);
  return yield* scanText(
    pipe(
      names,
      Arr.filter((name) => isChecked(name)),
      Arr.map((name): Listed => ({ name, file: files.join(root, name) })),
    ),
    ({ file }, source) => problemsIn(file, source),
  );
});
