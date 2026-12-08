import { groupOf } from "@r_masseater/node-repo/text";
import { Array as Arr, Option, Record as Rec, String as Str, pipe } from "effect";

import { SKILLS_END, SKILLS_START, namesSkill } from "#/shared/workspace/index.ts";

/**
 * A line naming more skills than this reads as a hand-written list of them.
 * @hime5 msch.enumeration-signals.most-names-in-a-line
 */
const MOST_NAMES_IN_A_LINE = 3;

/**
 * More consecutive list or table rows that each start with a skill than this read as a catalogue.
 * @hime5 msch.enumeration-signals.longest-row-run
 */
const LONGEST_ROW_RUN = 4;

/**
 * A flag shown with more values than this enumerates choices that belong to the command's help.
 * @hime5 msch.enumeration-signals.most-values-for-a-flag
 */
const MOST_VALUES_FOR_A_FLAG = 2;

/**
 * Lines are counted from one in findings while arrays count from zero.
 * @hime5 msch.enumeration-signals.first
 */
const FIRST = 1;

/**
 * Length of a run before any matching row.
 * @hime5 msch.enumeration-signals.none
 */
const NONE = 0;

/**
 * Recognizes a line that opens or closes a fenced code block.
 * @hime5 msch.enumeration-signals.fence
 */
const FENCE = /^\s*```/u;

/**
 * Reads the skill name at the start of a list item or table row.
 * @hime5 msch.enumeration-signals.row-start
 */
const ROW_START = /^\s*(?:[-*]|\d+\.|\|)\s*`?\/?(?:[a-z0-9-]+:)?(?<name>[a-z0-9-]+)/u;

/**
 * Finds a command-line flag followed by its value.
 * @hime5 msch.enumeration-signals.flag-with-value
 */
const FLAG_WITH_VALUE = /(?<flag>--[a-z][a-z-]*)[ =](?<value>[^\s-]\S*)/gu;

/**
 * Finds a flat bracketed list in text, such as an array literal.
 * @hime5 msch.enumeration-signals.array
 */
const ARRAY = /\[(?<elements>[^[\]{}]*)\]/gu;

/**
 * Splits list elements at commas that are not inside parentheses.
 * @hime5 msch.enumeration-signals.element-separator
 */
const ELEMENT_SEPARATOR = /,(?![^()]*\))/u;

/**
 * Extension of documents whose prose is checked for lists of skills.
 * @hime5 msch.enumeration-signals.markdown
 */
const MARKDOWN = ".md";

/** A line that looks like it enumerates skills, with why it was flagged. */
export interface Signal {
  readonly line: number;
  readonly reason: string;
}

/** Converts an array index into the line number a finding shows. */
const lineNumberOf = (index: number): number => index + FIRST;

/** Flips whether the reader is inside a code fence when a line is a fence marker. */
const toggled = (open: boolean, line: string): boolean =>
  pipe(
    Option.liftPredicate(line, (text) => FENCE.test(text)),
    Option.match({ onNone: () => open, onSome: () => !open }),
  );

/** Marks which lines belong to a fenced code block, whose content is code rather than prose. */
const insideFence = (lines: readonly string[]): readonly boolean[] =>
  pipe(
    Arr.scan(lines, false, toggled),
    Arr.drop(FIRST),
    Arr.zipWith(lines, (open, line) => open || FENCE.test(line)),
  );

/** Marks which lines sit in the generated skill list, which is allowed to enumerate. */
const insideGenerated = (lines: readonly string[]): readonly boolean[] =>
  pipe(
    Arr.scan(lines, false, (open, line) => {
      const opened = open || Str.includes(SKILLS_START)(line);
      return opened && !Str.includes(SKILLS_END)(line);
    }),
    Arr.drop(FIRST),
    Arr.zipWith(lines, (open, line) => open || Str.includes(SKILLS_END)(line)),
  );

/** Flags lines that name too many skills. */
const namesPerLine = (lines: readonly string[], entities: readonly string[]): readonly Signal[] =>
  pipe(
    lines,
    Arr.flatMap((line, index) => {
      const named = pipe(
        entities,
        Arr.filter((entity) => namesSkill(entity)(line)),
      );
      return pipe(
        Option.liftPredicate(named, (found) => found.length > MOST_NAMES_IN_A_LINE),
        Option.map((found): Signal => ({
          line: lineNumberOf(index),
          reason: `names ${String(found.length)} skills or plugins in one line (${Arr.join(found, ", ")}); derive the set from the directories or the frontmatter instead`,
        })),
        Option.toArray,
      );
    }),
  );

/** Tells whether a list or table row begins with a skill name. */
const startsWithEntity = (line: string, entities: readonly string[]): boolean =>
  pipe(
    groupOf("name")(ROW_START.exec(line)),
    Option.exists((name) => Arr.contains(entities, name)),
  );

/** Flags runs of rows that each begin with a skill, which form a catalogue. */
const rowRuns = (lines: readonly string[], entities: readonly string[]): readonly Signal[] => {
  const runs = pipe(
    lines,
    Arr.scan(NONE, (run, line) =>
      pipe(
        Option.liftPredicate(run + FIRST, () => startsWithEntity(line, entities)),
        Option.getOrElse(() => NONE),
      ),
    ),
    Arr.drop(FIRST),
  );
  return pipe(
    runs,
    Arr.flatMap((run, index) =>
      pipe(
        Option.liftPredicate(index, () => run === LONGEST_ROW_RUN + FIRST),
        Option.map((at): Signal => ({
          line: lineNumberOf(at),
          reason: `${String(LONGEST_ROW_RUN + FIRST)} or more rows in a row each start with a skill or plugin name; that table or list grows with every skill, so derive it`,
        })),
        Option.toArray,
      ),
    ),
  );
};

/** Flags lines that show one flag with several values, which spell out choices by hand. */
const repeatedFlags = (lines: readonly string[]): readonly Signal[] =>
  pipe(
    lines,
    Arr.flatMap((line, index) => {
      const pairs = pipe(
        Arr.fromIterable(Str.matchAll(FLAG_WITH_VALUE)(line)),
        Arr.flatMap((found) =>
          pipe(Option.all([groupOf("flag")(found), groupOf("value")(found)]), Option.toArray),
        ),
      );
      const byFlag = Arr.groupBy(pairs, ([flag]) => flag);
      return pipe(
        Rec.toEntries(byFlag),
        Arr.map(
          ([flag, found]) =>
            [
              flag,
              Arr.dedupe(
                pipe(
                  found,
                  Arr.map(([, value]) => value),
                ),
              ),
            ] as const,
        ),
        Arr.filter(([, values]) => values.length > MOST_VALUES_FOR_A_FLAG),
        Arr.map(([flag, values]): Signal => ({
          line: lineNumberOf(index),
          reason: `${flag} is given ${String(values.length)} different values by hand (${Arr.join(values, ", ")}); take the values from where they are defined`,
        })),
      );
    }),
  );

/** Flags bracketed lists that name skills. */
const namesInArrays = (text: string, entities: readonly string[]): readonly Signal[] =>
  pipe(
    Arr.fromIterable(Str.matchAll(ARRAY)(text)),
    Arr.flatMap((array) => {
      const elements = pipe(
        groupOf("elements")(array),
        Option.map(Str.split(ELEMENT_SEPARATOR)),
        Option.getOrElse((): readonly string[] => []),
      );
      const named = pipe(
        elements,
        Arr.filter((element) =>
          pipe(
            entities,
            Arr.some((entity) => new RegExp(`["'\`]${entity}["'\`]`, "u").test(element)),
          ),
        ),
      );
      return pipe(
        Option.liftPredicate(named, (found) => found.length > MOST_NAMES_IN_A_LINE),
        Option.map((found): Signal => ({
          line: lineNumberOf(Str.split("\n")(Str.slice(NONE, array.index)(text)).length - FIRST),
          reason: `an array lists ${String(found.length)} skills or plugins by name; read the directories instead`,
        })),
        Option.toArray,
      );
    }),
  );

/** Blanks code fences and generated sections so only hand-written prose is checked. */
const proseOf = (lines: readonly string[]): readonly string[] => {
  const fenced = insideFence(lines);
  const generated = insideGenerated(lines);
  return pipe(
    lines,
    Arr.map((line, index) => {
      const skipped = (fenced[index] ?? false) || (generated[index] ?? false);
      return pipe(
        Option.liftPredicate(line, () => !skipped),
        Option.getOrElse(() => ""),
      );
    }),
  );
};

/**
 * Finds the places in a document that list skills by hand, which go stale as skills change.
 * @internal
 */
export const enumerationSignals =
  (entities: readonly string[]) =>
  (file: string, text: string): readonly Signal[] => {
    const lines = Str.split("\n")(text);
    const prose = proseOf(lines);
    return pipe(
      Option.liftPredicate(file, Str.endsWith(MARKDOWN)),
      Option.match({
        onNone: () => [...namesInArrays(text, entities), ...repeatedFlags(lines)],
        onSome: () => [
          ...namesPerLine(prose, entities),
          ...rowRuns(prose, entities),
          ...repeatedFlags(lines),
        ],
      }),
    );
  };
