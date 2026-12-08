import { Array as Arr, Number as Num, Option, Order, Predicate, String as Str, pipe } from "effect";
import { isMap, isScalar, isSeq } from "yaml";

/**
 * Text a YAML node yields when it is not a string scalar or a map lacks the requested field.
 * @hime5 msch.yaml-nodes.empty
 */
const EMPTY = "";

/**
 * Orders text replacements from the end of a source toward its start, so applying one never shifts
 * the offsets of those still pending.
 */
const ByStartDescending = Order.mapInput(Order.flip(Num.Order), ({ start }: Edit) => start);

/**
 * Line break searched for backwards to find where the line holding an offset begins.
 * @hime5 msch.yaml-nodes.newline
 */
const NEWLINE = "\n";

/**
 * Offset of a source's first character, used when slicing and when no earlier line break exists.
 * @hime5 msch.yaml-nodes.first
 */
const FIRST = 0;

/**
 * Step from a line break to the character after it, where the following line starts.
 * @hime5 msch.yaml-nodes.next
 */
const NEXT = 1;

/**
 * Position within a YAML node's range tuple that holds the offset after its node and trailing
 * comment.
 * @hime5 msch.yaml-nodes.range-end
 */
const RANGE_END = 2;

/**
 * One replacement in a workflow file: the span between two offsets and the text that takes its
 * place.
 * @internal
 */
export interface Edit {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

/**
 * Reads the string value of a YAML node, or empty text when the node holds anything else.
 * @internal
 */
export const scalarText = (node: unknown): string =>
  pipe(
    Option.liftPredicate(node, isScalar),
    Option.map(({ value }) => value),
    Option.filter(Predicate.isString),
    Option.getOrElse(() => EMPTY),
  );

/**
 * Reads one string field of a YAML mapping, giving empty text for missing keys and non-mapping
 * nodes.
 * @internal
 */
export const fieldOf =
  (key: string) =>
  (node: unknown): string =>
    pipe(
      Option.liftPredicate(node, isMap),
      Option.map((map) => scalarText(map.get(key, true))),
      Option.getOrElse(() => EMPTY),
    );

/**
 * Reads the action or reusable workflow a workflow step or job refers to.
 * @internal
 */
export const usesOf = fieldOf("uses");

/**
 * A position in a workflow file's text, given as the whole text and a character index into it.
 * @internal
 */
export interface SourceOffset {
  readonly source: string;
  readonly offset: number;
}

/**
 * Finds the offset where the line containing a position begins, so an edit can keep that line's
 * indentation.
 * @internal
 */
export const lineStart = ({ source, offset }: SourceOffset): number =>
  pipe(
    source,
    Str.slice(FIRST, offset),
    Str.lastIndexOf(NEWLINE),
    Option.map((index) => index + NEXT),
    Option.getOrElse(() => FIRST),
  );

/** Reads the source range of a YAML mapping, if the node is one and the parser recorded it. */
const rangeOf = (node: unknown): Option.Option<readonly [number, number, number]> =>
  pipe(
    Option.liftPredicate(node, isMap),
    Option.flatMapNullishOr(({ range }) => range),
  );

/**
 * Offset where a YAML mapping begins in its source, if known.
 * @internal
 */
export const startOf = (node: unknown): Option.Option<number> =>
  pipe(
    rangeOf(node),
    Option.map(([start]) => start),
  );

/**
 * Offset where a YAML mapping ends in its source, including trailing comments, if known.
 * @internal
 */
export const endOf = (node: unknown): Option.Option<number> =>
  pipe(
    rangeOf(node),
    Option.map((range) => range[RANGE_END]),
  );

/**
 * A workflow file's text together with the replacements to make in it.
 * @internal
 */
export interface Edits {
  readonly source: string;
  readonly edits: readonly Edit[];
}

/** Replaces one span of a text with an edit's new text. */
const insertAt =
  (text: string) =>
  ({ start, end, text: insert }: Edit): string =>
    pipe(text, Str.slice(FIRST, start)) + insert + pipe(text, Str.slice(end));

/**
 * Rewrites a workflow file by making every replacement, latest first, so earlier offsets stay
 * valid.
 * @internal
 */
export const applyEdits = ({ source, edits }: Edits): string =>
  pipe(
    Arr.sort(edits, ByStartDescending),
    Arr.match({
      onEmpty: () => source,
      onNonEmpty: ([edit, ...rest]) => applyEdits({ source: insertAt(source)(edit), edits: rest }),
    }),
  );

/**
 * Lists the entries of a YAML sequence, or none when the node is something else.
 * @internal
 */
export const itemsOf = (node: unknown): readonly unknown[] =>
  pipe(
    Option.liftPredicate(node, isSeq),
    Option.map(({ items }): readonly unknown[] => items),
    Option.getOrElse((): readonly unknown[] => []),
  );
