import { unwrapExpression } from "@r_masseater/msch-workspace/read-estree";
import { Array as Arr, Option, pipe, Predicate } from "effect";
import type { ESTree } from "vite-plus/lint/plugins";

/** @hime5 msch.oracle-rules.static-values.zero */
const ZERO = 0;

export const staticStringOf = (node: ESTree.Node): Option.Option<string> => {
  const inner = unwrapExpression(node);
  if (inner.type === "Literal" && Predicate.isString(inner.value)) {
    return Option.some(inner.value);
  }
  if (inner.type === "TemplateLiteral" && inner.expressions.length === ZERO) {
    return pipe(
      Arr.head(inner.quasis),
      Option.flatMap((quasi) => Option.fromNullishOr(quasi.value.cooked)),
    );
  }
  return Option.none();
};
