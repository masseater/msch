import { TS_WRAPPER_TYPES } from "@r_masseater/msch-vocabulary";
import { Array as Arr, Option, pipe, Predicate } from "effect";
import type { ESTree } from "vite-plus/lint/plugins";

const isInsideArgument = ({ type }: ESTree.Node): boolean =>
  type === "ArrayExpression" ||
  type === "ConditionalExpression" ||
  type === "LogicalExpression" ||
  type === "ObjectExpression" ||
  type === "Property" ||
  type === "SpreadElement" ||
  pipe(
    TS_WRAPPER_TYPES,
    Arr.some((wrapper) => wrapper === type),
  );

export const callTaking = (
  node: ESTree.Node,
): Option.Option<ESTree.CallExpression | ESTree.NewExpression> => {
  const { parent } = node;
  if (Predicate.isNullish(parent)) {
    return Option.none();
  }
  if (parent.type === "CallExpression" || parent.type === "NewExpression") {
    return pipe(
      Option.some(parent),
      Option.filter(({ callee }) => callee !== node),
    );
  }
  if (isInsideArgument(parent)) {
    return callTaking(parent);
  }
  return Option.none();
};
