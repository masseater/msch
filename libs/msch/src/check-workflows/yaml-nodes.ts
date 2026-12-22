import type { defineRule } from "@r_masseater/fu4";
import { Array as Arr, Number as Num, Option, Order, Predicate, String as Str, pipe } from "effect";
import { isMap, isScalar, isSeq } from "yaml";
import type { Document, Pair } from "yaml";

type SyntaxNode = NonNullable<
  Parameters<Parameters<typeof defineRule>[0]["check"]>[0]["source"]["syntax"]
>;

/** @hime5 msch.yaml-nodes.empty */
const EMPTY = "";

const ByStartDescending = Order.mapInput(Order.flip(Num.Order), ({ start }: Edit) => start);

/** @hime5 msch.yaml-nodes.newline */
const NEWLINE = "\n";

/** @hime5 msch.yaml-nodes.first */
const FIRST = 0;

/** @hime5 msch.yaml-nodes.next */
const NEXT = 1;

/** @hime5 msch.yaml-nodes.range-end */
const RANGE_END = 2;

/**
 * @internal
 */
export type Edit = Pick<SyntaxNode, "start" | "end" | "text">;

/** @internal */
export const scalarText = (node: unknown): string =>
  pipe(
    Option.liftPredicate(node, isScalar),
    Option.map(({ value }) => value),
    Option.filter(Predicate.isString),
    Option.getOrElse(() => EMPTY),
  );

/** @internal */
export const fieldOf =
  (key: string) =>
  (node: unknown): string =>
    pipe(
      Option.liftPredicate(node, isMap),
      Option.map((map) => scalarText(map.get(key, true))),
      Option.getOrElse(() => EMPTY),
    );

/** @internal */
export const usesOf = fieldOf("uses");

/**
 * @hime5 msch.yaml-nodes.source-offset
 * @internal
 */
export interface SourceOffset {
  readonly source: string;
  readonly offset: number;
}

/** @internal */
export const lineStart = ({ source, offset }: SourceOffset): number =>
  pipe(
    source,
    Str.slice(FIRST, offset),
    Str.lastIndexOf(NEWLINE),
    Option.map((index) => index + NEXT),
    Option.getOrElse(() => FIRST),
  );

const rangeOf = (node: unknown): Option.Option<readonly [number, number, number]> =>
  pipe(
    Option.liftPredicate(node, isMap),
    Option.flatMapNullishOr(({ range }) => range),
  );

/** @internal */
export const startOf = (node: unknown): Option.Option<number> =>
  pipe(
    rangeOf(node),
    Option.map(([start]) => start),
  );

/** @internal */
export const endOf = (node: unknown): Option.Option<number> =>
  pipe(
    rangeOf(node),
    Option.map((range) => range[RANGE_END]),
  );

/**
 * @hime5 msch.yaml-nodes.edits
 * @internal
 */
export interface Edits {
  readonly source: string;
  readonly edits: readonly Edit[];
}

const insertAt =
  (text: string) =>
  ({ start, end, text: insert }: Edit): string =>
    pipe(text, Str.slice(FIRST, start)) + insert + pipe(text, Str.slice(end));

/** @internal */
export const applyEdits = ({ source, edits }: Edits): string =>
  pipe(
    Arr.sort(edits, ByStartDescending),
    Arr.match({
      onEmpty: () => source,
      onNonEmpty: ([edit, ...rest]) => applyEdits({ source: insertAt(source)(edit), edits: rest }),
    }),
  );

/** @internal */
export const itemsOf = (node: unknown): readonly unknown[] =>
  pipe(
    Option.liftPredicate(node, isSeq),
    Option.map(({ items }): readonly unknown[] => items),
    Option.getOrElse((): readonly unknown[] => []),
  );

/** @internal */
export const pairsAt = (document: Document, path: readonly string[]): readonly Pair[] =>
  pipe(
    Option.liftPredicate(document.getIn(path, true), isMap),
    Option.map(({ items }): readonly Pair[] => items),
    Option.getOrElse((): readonly Pair[] => []),
  );

/** @internal */
export const isRequiredValue = (value: unknown): boolean =>
  pipe(
    Option.liftPredicate(value, isMap),
    Option.map((map) => map.get("required", true)),
    Option.exists((required) => isScalar(required) && required.value === true),
  );

/** @internal */
export const stepsOf = (job: unknown): readonly unknown[] =>
  pipe(
    Option.liftPredicate(job, isMap),
    Option.map((map) => itemsOf(map.get("steps", true))),
    Option.getOrElse((): readonly unknown[] => []),
  );
