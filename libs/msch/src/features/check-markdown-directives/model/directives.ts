import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Match, Option, String as Str, pipe } from "effect";

import type { Listed } from "#/shared/lib/scanned-files.ts";
import { scanText } from "#/shared/lib/scanned-files.ts";
import { positionOf, problemAtIndex } from "#/shared/lib/text-position.ts";

/** @hime5 msch.directives.rule Rule name under which comments that turn Markdown checks off are reported. */
const RULE: RuleName = "markdown-directive";

/** @hime5 msch.directives.start Offset of the first character, used when a match has no index. */
const START = 0;

/** @hime5 msch.directives.second Offset that converts one-based line and column numbers to array positions and picks the second result of an accumulation. */
const SECOND = 1;

/** @hime5 msch.directives.odd Remainder that marks an odd count of backticks, meaning the position is inside a code span. */
const ODD = 1;

/** @hime5 msch.directives.pair Divisor for counting backticks in opening and closing pairs. */
const PAIR = 2;

/** @hime5 msch.directives.markdown Extension of files the check scans. */
const MARKDOWN = ".md";

/** @hime5 msch.directives.skipped-directories Directories whose Markdown comes from elsewhere, such as installed skills, fixtures and upstream copies, and is left unchecked. */
const SKIPPED_DIRECTORIES = [".agents/skills/", "/fixtures/", "/upstream/"];

/** @hime5 msch.directives.skipped-files Generated or tool-owned Markdown files that may carry their own suppression comments. */
const SKIPPED_FILES = ["CHANGELOG.md", "CLAUDE.md"];

/** @hime5 msch.directives.disable-comment Matches y8, markdownlint and textlint comments that disable, enable or reconfigure a check. */
const DISABLE =
  /<!--\s*(?:y8|markdownlint|textlint)-(?:disable|enable|capture|restore|configure-file)(?:-next-line|-line|-file)?(?:\s[\s\S]*?)?-->/giu;

/** @hime5 msch.directives.fence Matches the opening or closing line of a fenced code block. */
const FENCE = /^\s{0,3}(?:`{3,}|~{3,})/u;

/** @hime5 msch.directives.backtick Matches each backtick, to count code span delimiters before a position. */
const BACKTICK = /`/gu;

/** @hime5 msch.directives.message Explains that checks stay on under msch and that the reported problem or the check itself must be fixed instead. */
const MESSAGE =
  "This comment turns a Markdown or text check off. Checks are not turned off in a repository that uses msch: fix what the check reports, or, when the check itself is wrong, fix the check in msch.";

const fenceStep = (inside: boolean, line: string): readonly [boolean, boolean] =>
  Match.value(FENCE.test(line)).pipe(
    Match.when(true, (): readonly [boolean, boolean] => [!inside, true]),
    Match.orElse((): readonly [boolean, boolean] => [inside, inside]),
  );

const insideCodeSpan = (before: string): boolean =>
  Arr.fromIterable(Str.matchAll(BACKTICK)(before)).length % PAIR === ODD;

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
