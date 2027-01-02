import { Option, pipe } from "effect";
import { isMap } from "yaml";

/** @hime5 msch.node-range.range-end */
const RANGE_END = 2;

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
