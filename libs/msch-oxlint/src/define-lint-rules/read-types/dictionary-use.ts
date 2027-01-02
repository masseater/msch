import { memberSegmentOf } from "@r_masseater/msch-workspace/read-estree";
import { Array as Arr, Option, Predicate, pipe } from "effect";
import type { ESTree } from "vite-plus/lint/plugins";

import type { TypedContext } from "#/define-lint-rules/typed-rule.ts";

/** @hime5 msch.dictionary-use.lookup-functions */
const LOOKUPS = ["get", "has"] as const;

const isLookedUp = (identifier: ESTree.Node): boolean => {
  const { parent } = identifier;
  if (Predicate.isNullish(parent)) {
    return false;
  }
  if (parent.type === "MemberExpression") {
    return parent.object === identifier && Option.isNone(memberSegmentOf(parent));
  }
  return (
    parent.type === "CallExpression" &&
    parent.callee.type === "MemberExpression" &&
    pipe(
      memberSegmentOf(parent.callee),
      Option.exists((name) => Arr.contains(LOOKUPS, name)),
    )
  );
};

const isCopy = (node: ESTree.Node): boolean =>
  node.type === "ObjectExpression" &&
  Arr.isReadonlyArrayNonEmpty(node.properties) &&
  pipe(
    node.properties,
    Arr.every(({ type }) => type === "SpreadElement"),
  );

export const isDictionary = (context: TypedContext, node: ESTree.VariableDeclarator): boolean =>
  Option.exists(Option.fromNullishOr(node.init), isCopy) ||
  pipe(
    context.sourceCode.getDeclaredVariables(node),
    Arr.flatMap(({ references }) => references),
    Arr.some(({ identifier }) => isLookedUp(identifier)),
  );
