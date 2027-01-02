import { memberSegmentOf, unwrapExpression } from "@r_masseater/msch-workspace/read-estree";
import { Array as Arr, Option, Predicate, pipe } from "effect";
import type { ESTree } from "vite-plus/lint/plugins";

import { isFunctionExpression } from "#/define-lint-rules/body-nodes.ts";
import type { FunctionNode } from "#/define-lint-rules/body-nodes.ts";
import { membersOf } from "#/define-lint-rules/read-types/effect-types.ts";
import type { Variable } from "#/define-lint-rules/read-types/variable-references.ts";
import type { ParserServices } from "#/define-lint-rules/typed-rule.ts";

import { isDrawingMember, isOwnAt } from "./drawing-owner.ts";
import type { Owner } from "./drawing-owner.ts";
import { holdsDrawing } from "./drawing-types.ts";
import { isEmpty } from "./empty-type.ts";

/** @hime5 msch.drawing-calls.call */
export type Call = ESTree.CallExpression | ESTree.NewExpression;

/** @hime5 msch.drawing-calls.listener-methods */
const LISTENER_METHODS: readonly string[] = [
  "addEventListener",
  "dispatchEvent",
  "removeEventListener",
];

/** @hime5 msch.drawing-calls.walk */
const WALK = "forEach";

export const functionIn = ({ defs }: Variable): Option.Option<FunctionNode> =>
  pipe(
    defs,
    Arr.findFirst(({ node }): Option.Option<FunctionNode> => {
      if (node.type === "FunctionDeclaration") {
        return Option.some(node);
      }
      if (node.type !== "VariableDeclarator") {
        return Option.none();
      }
      return pipe(
        Option.fromNullishOr(node.init),
        Option.map(unwrapExpression),
        Option.filter(isFunctionExpression),
      );
    }),
  );

const isParameter = ({ defs }: Variable): boolean =>
  pipe(
    defs,
    Arr.some(({ type }) => type === "Parameter"),
  );

export const isDiscarded = ({ parent }: ESTree.Node): boolean => {
  if (Predicate.isNullish(parent)) {
    return false;
  }
  if (
    parent.type === "ChainExpression" ||
    parent.type === "ConditionalExpression" ||
    parent.type === "LogicalExpression"
  ) {
    return isDiscarded(parent);
  }
  return (
    parent.type === "ExpressionStatement" ||
    (parent.type === "UnaryExpression" && parent.operator === "void")
  );
};

export const methodEffect = (services: ParserServices, callee: ESTree.MemberExpression): Owner => {
  const name = memberSegmentOf(callee);
  if (Option.exists(name, (method) => Arr.contains(LISTENER_METHODS, method))) {
    return "hidden";
  }
  if (isDrawingMember(services, callee)) {
    return "drawing";
  }
  if (Option.contains(name, WALK) && !isOwnAt(services, callee.property)) {
    return "local";
  }
  return "hidden";
};

export const functionEffect = (variable: Variable): Owner => {
  if (Option.isSome(functionIn(variable))) {
    return "local";
  }
  if (isParameter(variable)) {
    return "given";
  }
  return "hidden";
};

export const returnsNothing = (services: ParserServices, call: Call): boolean =>
  pipe(membersOf(services.getTypeAtLocation(call).native), Arr.every(isEmpty));

export const handedOn = (services: ParserServices, call: Call): Owner => {
  const handsDrawing = pipe(
    call.arguments,
    Arr.some((given) =>
      holdsDrawing(services.program.native)(services.getTypeAtLocation(given).native),
    ),
  );
  if (handsDrawing) {
    return "drawing";
  }
  return "local";
};
