import { problemAtPosition } from "@r_masseater/repo-kit/problem";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Option, String as Str, pipe } from "effect";

/**
 * Offset where a source begins.
 * @hime5 msch.text-position.start
 */
const START = 0;

/**
 * Columns are counted from one in findings.
 * @hime5 msch.text-position.first-column
 */
const FIRST_COLUMN = 1;

/** Turns an offset in a source into the line and column a finding shows. */
export const positionOf =
  (source: string) =>
  (index: number): Pick<Problem, "line" | "column"> => {
    const before = pipe(source, Str.slice(START, index), Str.split("\n"));
    return {
      line: before.length,
      column: pipe(
        Arr.last(before),
        Option.match({ onNone: () => FIRST_COLUMN, onSome: (last) => last.length + FIRST_COLUMN }),
      ),
    };
  };

/** Builds a finding of a rule at an offset in a source. */
export const problemAtIndex =
  (rule: RuleName) =>
  (file: string, source: string) =>
  (index: number, message: string): Problem =>
    problemAtPosition(rule)(file, positionOf(source)(index), message);
