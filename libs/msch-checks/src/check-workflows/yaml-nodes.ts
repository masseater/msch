import type { defineRule } from "@r_masseater/fu4";
import { Array as Arr, Number as Num, Option, Order, pipe, Predicate, String as Str } from "effect";
import { isMap, isScalar, isSeq } from "yaml";
import type { Document, Pair } from "yaml";

type SyntaxNode = NonNullable<
  Parameters<Parameters<typeof defineRule>[0]["check"]>[0]["source"]["syntax"]
>;

/** @hime5 msch.yaml-nodes.no-text */
const NO_TEXT = "";

const ByStartDescending = Order.mapInput(Order.flip(Num.Order), ({ start }: Edit) => start);

/** @hime5 msch.yaml-nodes.newline */
const NEWLINE = "\n";

/** @hime5 msch.yaml-nodes.start */
const START = 0;

/** @hime5 msch.yaml-nodes.step */
const STEP = 1;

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
    Option.getOrElse(() => NO_TEXT),
  );

/** @internal */
export const fieldOf =
  (key: string) =>
  (node: unknown): string =>
    pipe(
      Option.liftPredicate(node, isMap),
      Option.map((map) => scalarText(map.get(key, true))),
      Option.getOrElse(() => NO_TEXT),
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
    Str.slice(START, offset),
    Str.lastIndexOf(NEWLINE),
    Option.map((index) => index + STEP),
    Option.getOrElse(() => START),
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
    pipe(text, Str.slice(START, start)) + insert + pipe(text, Str.slice(end));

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
