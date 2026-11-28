import { Array as Arr, Effect, Match, Option, Record as Rec, String as Str, pipe } from "effect";

import type { Problem, RuleName } from "#/shared/lib/problem.ts";
import { RepositoryFiles } from "#/shared/lib/repository-files.ts";
import type { Listed } from "#/shared/lib/scanned-files.ts";
import { scanText } from "#/shared/lib/scanned-files.ts";
import { positionOf, problemAtIndex } from "#/shared/lib/text-position.ts";

const RULE: RuleName = "markdown-directive";
const START = 0;
const SECOND = 1;
const ODD = 1;
const PAIR = 2;
const MARKDOWN = ".md";
const SKIPPED_DIRECTORIES = [".agents/skills/", "/fixtures/", "/upstream/"];
const SKIPPED_FILES = ["CHANGELOG.md", "CLAUDE.md"];

const DISABLE =
  /<!--\s*(?:y8|markdownlint|textlint)-disable(?:-next-line|-line|-file)?(?<rest>(?:\s[\s\S]*?)?)-->/giu;
const FENCE = /^\s{0,3}(?:`{3,}|~{3,})/u;
const BACKTICK = /`/gu;
const DESCRIPTION = / -- .*/u;
const SEPARATORS = /[\s,]+/u;

const MESSAGE =
  "Name the rules this comment disables, as in `<!-- y8-disable MD033 -->`. A comment with no rule name stops every rule, so it also hides violations that are added later.";

const fenceStep = (inside: boolean, line: string): readonly [boolean, boolean] =>
  Match.value(FENCE.test(line)).pipe(
    Match.when(true, (): readonly [boolean, boolean] => [!inside, true]),
    Match.orElse((): readonly [boolean, boolean] => [inside, inside]),
  );

const insideCodeSpan = (before: string): boolean =>
  Arr.fromIterable(Str.matchAll(BACKTICK)(before)).length % PAIR === ODD;

const namedRules = (rest: string): readonly string[] =>
  pipe(rest, Str.replace(DESCRIPTION, ""), Str.split(SEPARATORS), Arr.filter(Str.isNonEmpty));

const restOf = (found: RegExpMatchArray): string =>
  pipe(
    Option.fromNullishOr(found.groups),
    Option.flatMap(Rec.get("rest")),
    Option.getOrElse(() => ""),
  );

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
    Arr.filter((match) => Arr.isReadonlyArrayEmpty(namedRules(restOf(match)))),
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
