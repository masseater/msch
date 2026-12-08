import { problemAtPosition } from "@r_masseater/repo-kit/problem";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Option, String as Str, pipe } from "effect";

/** @hime5 msch.text-position.start Offset where a source begins. */
const START = 0;

/** @hime5 msch.text-position.first-column Columns are counted from one in findings. */
const FIRST_COLUMN = 1;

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

export const problemAtIndex =
  (rule: RuleName) =>
  (file: string, source: string) =>
  (index: number, message: string): Problem =>
    problemAtPosition(rule)(file, positionOf(source)(index), message);
