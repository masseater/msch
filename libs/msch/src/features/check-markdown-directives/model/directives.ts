import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Match, Option, String as Str, pipe } from "effect";

import type { Listed } from "#/shared/lib/scanned-files.ts";
import { scanText } from "#/shared/lib/scanned-files.ts";
import { positionOf, problemAtIndex } from "#/shared/lib/text-position.ts";

/**
 * Rule name under which comments that turn Markdown checks off are reported.
 * @hime5 msch.directives.rule
 */
const RULE: RuleName = "markdown-directive";

/**
 * Offset of the first character, used when a match has no index.
 * @hime5 msch.directives.start
 */
const START = 0;

/**
 * Offset that converts one-based line and column numbers to array positions and picks the second
 * result of an accumulation.
 * @hime5 msch.directives.second
 */
const SECOND = 1;

/**
 * Remainder that marks an odd count of backticks, meaning the position is inside a code span.
 * @hime5 msch.directives.odd
 */
const ODD = 1;

/**
 * Divisor for counting backticks in opening and closing pairs.
 * @hime5 msch.directives.pair
 */
const PAIR = 2;

/**
 * Extension of files the check scans.
 * @hime5 msch.directives.markdown
 */
const MARKDOWN = ".md";

/**
 * Directories whose Markdown comes from elsewhere, such as installed skills, fixtures and upstream
 * copies, and is left unchecked.
 * @hime5 msch.directives.skipped-directories
 */
const SKIPPED_DIRECTORIES = [".agents/skills/", "/fixtures/", "/upstream/"];

/**
 * Generated or tool-owned Markdown files that may carry their own suppression comments.
 * @hime5 msch.directives.skipped-files
 */
const SKIPPED_FILES = ["CHANGELOG.md", "CLAUDE.md"];

/**
 * Matches y8, markdownlint and textlint comments that disable, enable or reconfigure a check.
 * @hime5 msch.directives.disable-comment
 */
const DISABLE =
  /<!--\s*(?:y8|markdownlint|textlint)-(?:disable|enable|capture|restore|configure-file)(?:-next-line|-line|-file)?(?:\s[\s\S]*?)?-->/giu;

/**
 * Matches the opening or closing line of a fenced code block.
 * @hime5 msch.directives.fence
 */
const FENCE = /^\s{0,3}(?:`{3,}|~{3,})/u;

/**
 * Matches each backtick, to count code span delimiters before a position.
 * @hime5 msch.directives.backtick
 */
const BACKTICK = /`/gu;

/**
 * Explains that checks stay on under msch and that the reported problem or the check itself must be
 * fixed instead.
 * @hime5 msch.directives.message
 */
const MESSAGE =
  "This comment turns a Markdown or text check off. Checks are not turned off in a repository that uses msch: fix what the check reports, or, when the check itself is wrong, fix the check in msch.";

/** Tracks entering and leaving fenced code blocks line by line, counting fence lines as code. */
const fenceStep = (inside: boolean, line: string): readonly [boolean, boolean] =>
  Match.value(FENCE.test(line)).pipe(
    Match.when(true, (): readonly [boolean, boolean] => [!inside, true]),
    Match.orElse((): readonly [boolean, boolean] => [inside, inside]),
  );

/** Tells whether the text before a position leaves an inline code span open. */
const insideCodeSpan = (before: string): boolean =>
  Arr.fromIterable(Str.matchAll(BACKTICK)(before)).length % PAIR === ODD;

/** Reports every suppression comment in a Markdown file that is not inside code. */
const problemsIn = (file: string, source: string): readonly Problem[] => {
  const lines = Str.split("\n")(source);
  const fenced = Arr.mapAccum(lines, false, fenceStep)[SECOND];
  const isCode = (index: number): boolean => {
    const { line, column } = positionOf(source)(index);
    return (
      pipe(
        Arr.get(fenced, line - SECOND),
        Option.getOrElse(() => false),
      ) ||
      pipe(
        Arr.get(lines, line - SECOND),
        Option.map(Str.slice(START, column - SECOND)),
        Option.exists(insideCodeSpan),
      )
    );
  };
  return pipe(
    Arr.fromIterable(Str.matchAll(DISABLE)(source)),
    Arr.filter((match) => !isCode(match.index ?? START)),
    Arr.map((match) => problemAtIndex(RULE)(file, source)(match.index ?? START, MESSAGE)),
  );
};

/** Tells whether a listed file is Markdown the check covers rather than skipped content. */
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

/**
 * Reports comments in the repository's Markdown that turn a lint or text check off.
 * @internal
 */
export const checkMarkdownDirectives = Effect.fn("checkMarkdownDirectives")(
  function* checkMarkdownDirectives(root: string) {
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
  },
);
