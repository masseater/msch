import { matcher } from "@r_masseater/path-kit";
import { Array as Arr, Option, Schema, String as Str, pipe } from "effect";

import { PLACES } from "./declaration-places.ts";
import type { FoundComment } from "./found-comment.ts";

const Patterns = Schema.Array(Schema.String);

const Above = Schema.Struct({
  files: Patterns,
  text: Schema.String,
  above: Schema.Literals(PLACES),
});

const OnLine = Schema.Struct({ files: Patterns, text: Schema.String, line: Schema.Int });

const After = Schema.Struct({ files: Patterns, text: Schema.String, after: Schema.String });

const Within = Schema.Struct({ files: Patterns, text: Schema.String, within: Patterns });

export const CommentAllowance = Schema.Union([Above, OnLine, After, Within]);

export type Allowance = typeof CommentAllowance.Type;

/** @hime5 msch.comment-allowances.located */
export interface Located {
  readonly name: string;
  readonly source: string;
  readonly comment: FoundComment;
}

/** @hime5 msch.comment-allowances.line-break */
const LINE_BREAK = "\n";

/** @hime5 msch.comment-allowances.file-start */
const FILE_START = 0;

/** @hime5 msch.comment-allowances.section-header */
const SECTION_HEADER =
  /^(?:\[\[?\s*(?<table>[^\]\s]+)\s*\]\]?|["']?(?<key>[^\s#"':][^"':]*)["']?\s*:)/u;

/** @hime5 msch.comment-allowances.subsection-separator */
const SUBSECTION = ".";

const linesBefore = ({ source, comment }: Located): readonly string[] =>
  Str.split(Str.slice(FILE_START, comment.index)(source), LINE_BREAK);

const codeBefore = (located: Located): string =>
  pipe(
    Arr.last(linesBefore(located)),
    Option.getOrElse(() => ""),
    Str.trim,
  );

const lineOf = (located: Located): number => linesBefore(located).length;

const sectionName = (line: string): Option.Option<string> =>
  pipe(
    Option.fromNullishOr(SECTION_HEADER.exec(line)),
    Option.flatMap((match) => Option.fromNullishOr(match.groups)),
    Option.flatMap(({ table, key }) =>
      Option.orElse(Option.fromNullishOr(table), () => Option.fromNullishOr(key)),
    ),
  );

const sectionOf = (located: Located): Option.Option<string> =>
  pipe(linesBefore(located), Arr.reverse, Arr.findFirst(sectionName));

const inSection =
  (sections: readonly string[]) =>
  (name: string): boolean =>
    pipe(
      sections,
      Arr.some((section) => name === section || Str.startsWith(`${section}${SUBSECTION}`)(name)),
    );

const whole = (pattern: string): RegExp => new RegExp(`^(?:${pattern})$`, "u");

const placed =
  (allowance: Allowance) =>
  (located: Located): boolean => {
    if ("above" in allowance) {
      return pipe(located.comment.places, Arr.contains(allowance.above));
    }
    if ("line" in allowance) {
      return lineOf(located) === allowance.line;
    }
    if ("after" in allowance) {
      return whole(allowance.after).test(codeBefore(located));
    }
    return (
      Str.isNonEmpty(codeBefore(located)) &&
      Option.exists(sectionOf(located), inSection(allowance.within))
    );
  };

const allows =
  (allowance: Allowance) =>
  (located: Located): boolean =>
    matcher(allowance.files)(located.name) &&
    whole(allowance.text).test(located.comment.text) &&
    placed(allowance)(located);

export const matched = (allowances: readonly Allowance[], located: Located): readonly number[] =>
  pipe(
    allowances,
    Arr.map((allowance, index) => [allowance, index] as const),
    Arr.filter(([allowance]) => allows(allowance)(located)),
    Arr.map(([, index]) => index),
  );
