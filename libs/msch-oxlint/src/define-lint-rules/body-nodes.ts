import { TS_WRAPPER_TYPES } from "@r_masseater/msch-vocabulary";
import { childNodesOf, unwrapExpression } from "@r_masseater/msch-workspace/read-estree";
import { Array as Arr, Option, Predicate, String as Str, pipe } from "effect";
import type { ESTree } from "vite-plus/lint/plugins";

import { nodeOf } from "./autofix.ts";

/** @hime5 msch.body-nodes.function-node */
export type FunctionNode = ESTree.ArrowFunctionExpression | ESTree.Function;

/** @hime5 msch.body-nodes.named-function */
export interface NamedFunction {
  readonly name: string;
  readonly node: FunctionNode;
}

/** @hime5 msch.body-nodes.type-prefix */
const TYPE_PREFIX = "TS";

export const isFunctionExpression = (node: ESTree.Node): node is FunctionNode =>
  node.type === "ArrowFunctionExpression" || node.type === "FunctionExpression";

const isTypeNode = ({ type }: ESTree.Node): boolean =>
  Str.startsWith(TYPE_PREFIX)(type) &&
  !pipe(
    TS_WRAPPER_TYPES,
    Arr.some((wrapper) => wrapper === type),
  );

export const nodesIn =
  (isHidden: (node: ESTree.Node) => boolean) =>
  (node: ESTree.Node): readonly ESTree.Node[] => [
    node,
    ...pipe(
      childNodesOf(node),
      Arr.filter((child) => !isTypeNode(child) && !isHidden(child)),
      Arr.flatMap(nodesIn(isHidden)),
    ),
  ];

const declaredFunctions = (node: ESTree.Node): readonly NamedFunction[] => {
  if (node.type === "FunctionDeclaration") {
    return pipe(
      Option.fromNullishOr(node.id),
      Option.match({
        onNone: () => [{ name: "default", node }],
        onSome: ({ name }) => [{ name, node }],
      }),
    );
  }
  if (node.type !== "VariableDeclaration") {
    return [];
  }
  return pipe(
    node.declarations,
    Arr.map(({ id, init }) =>
      Option.all({
        name: pipe(
          nodeOf("Identifier")(id),
          Option.map(({ name }) => name),
        ),
        node: pipe(
          Option.fromNullishOr(init),
          Option.map(unwrapExpression),
          Option.filter(isFunctionExpression),
        ),
      }),
    ),
    Arr.getSomes,
  );
};

const exported = (statement: ESTree.Program["body"][number]): Option.Option<ESTree.Node> => {
  if (
    statement.type === "ExportNamedDeclaration" ||
    statement.type === "ExportDefaultDeclaration"
  ) {
    return Option.fromNullishOr(statement.declaration);
  }
  return Option.some(statement);
};

export const moduleFunctions = ({ body }: ESTree.Program): readonly NamedFunction[] =>
  pipe(body, Arr.map(exported), Arr.getSomes, Arr.flatMap(declaredFunctions));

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
