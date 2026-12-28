import { readGfm } from "@r_masseater/msch-workspace/gfm-markdown";
import { scanText } from "@r_masseater/msch-workspace/scanned-files";
import { problemAtIndex, startOffsetOf } from "@r_masseater/msch-workspace/text-position";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Predicate, String as Str, pipe } from "effect";

type Listed = Parameters<typeof scanText>[0][number];

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.directives.rule */
const RULE: RuleName = "markdown-directive";

/** @hime5 msch.directives.start */
const START = 0;

/** @hime5 msch.directives.markdown */
const MARKDOWN = ".md";

/** @hime5 msch.directives.skipped-directories */
const SKIPPED_DIRECTORIES = [".agents/skills/", "/fixtures/", "/upstream/"];

/** @hime5 msch.directives.skipped-files */
const SKIPPED_FILES = ["CHANGELOG.md", "CLAUDE.md"];

/** @hime5 msch.directives.comment-open */
const COMMENT_OPEN = "<!--";

/** @hime5 msch.directives.comment-close */
const COMMENT_CLOSE = "-->";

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

const nextCommentIn = (
  htmlValue: string,
  cursor: number,
): Option.Option<{ readonly start: number; readonly body: string; readonly next: number }> =>
  pipe(
    Str.indexOf(COMMENT_OPEN)(Str.slice(cursor)(htmlValue)),
    Option.flatMap((open) => {
      const start = cursor + open;
      const afterOpen = start + COMMENT_OPEN.length;
      return pipe(
        Str.indexOf(COMMENT_CLOSE)(Str.slice(afterOpen)(htmlValue)),
        Option.map((close) => ({
          start,
          body: Str.slice(afterOpen, afterOpen + close)(htmlValue),
          next: afterOpen + close + COMMENT_CLOSE.length,
        })),
      );
    }),
  );

const commentOffsetsIn = (htmlValue: string, baseOffset: number): readonly number[] => {
  const found: number[] = [];
  let cursor = START;
  while (cursor < htmlValue.length) {
    const comment = nextCommentIn(htmlValue, cursor);
    if (Option.isNone(comment)) {
      return found;
    }
    if (isDisableBody(comment.value.body)) {
      found.push(baseOffset + comment.value.start);
    }
    cursor = comment.value.next;
  }
  return found;
};

const collectDirectiveOffsets = (node: unknown): readonly number[] => {
  if (!Predicate.isReadonlyObject(node)) {
    return [];
  }
  if (node["type"] === "html" && Predicate.isString(node["value"])) {
    return commentOffsetsIn(node["value"], startOffsetOf(node));
  }
  if (Arr.isArray(node["children"])) {
    return pipe(node["children"], Arr.flatMap(collectDirectiveOffsets));
  }
  return [];
};

const problemsIn = (file: string, source: string): readonly Problem[] =>
  pipe(
    collectDirectiveOffsets(readGfm(source)),
    Arr.map((offset) => problemAtIndex(RULE)(file, source)(offset, MESSAGE)),
  );

const isChecked = (name: string): boolean =>
  Str.endsWith(MARKDOWN)(name) &&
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
