import { Array as Arr, Option, Predicate, pipe } from "effect";
import type { ESTree } from "vite-plus/lint/plugins";

import { nodesIn } from "./node-search.ts";

/** @hime5 msch.constant-roles.role */
type Role = "argument" | "comparison" | "index" | "offset" | "scale" | "value";

/** @hime5 msch.constant-roles.position-roles */
const POSITIONS: readonly Role[] = ["index", "offset"];

/** @hime5 msch.constant-roles.several-roles */
const SEVERAL_ROLES = 2;

/** @hime5 msch.constant-roles.offset-operators */
const OFFSETS: readonly string[] = ["+", "-"];

/** @hime5 msch.constant-roles.scale-operators */
const SCALES: readonly string[] = ["%", "*", "**", "/"];

const binaryRole = (operator: string): Role => {
  if (Arr.contains(OFFSETS, operator)) {
    return "offset";
  }
  if (Arr.contains(SCALES, operator)) {
    return "scale";
  }
  return "comparison";
};

const roleUnder = (parent: ESTree.Node, node: ESTree.Node): Option.Option<Role> => {
  if (parent.type === "MemberExpression" && parent.computed && parent.property === node) {
    return Option.some("index");
  }
  if (parent.type === "BinaryExpression") {
    return Option.some(binaryRole(parent.operator));
  }
  if (parent.type === "CallExpression" && parent.callee !== node) {
    return Option.some("argument");
  }
  if (parent.type === "Property" && parent.value === node) {
    return Option.some("value");
  }
  return Option.none();
};

const roleOf = (node: ESTree.Node): Option.Option<Role> =>
  pipe(
    Option.fromNullishOr(node.parent),
    Option.flatMap((parent) => roleUnder(parent, node)),
  );

const numberConstantOf = (node: ESTree.Node): readonly string[] => {
  if (
    node.type === "VariableDeclarator" &&
    node.id.type === "Identifier" &&
    Predicate.isNotNull(node.init) &&
    node.init.type === "Literal" &&
    Predicate.isNumber(node.init.value)
  ) {
    return [node.id.name];
  }
  return [];
};

export const mayMisuseConstantIn = (root: object): boolean => {
  const nodes = nodesIn(root);
  return pipe(
    nodes,
    Arr.flatMap(numberConstantOf),
    Arr.some((name) => {
      const roles = pipe(
        nodes,
        Arr.filter((node) => node.type === "Identifier" && node.name === name),
        Arr.map(roleOf),
        Arr.getSomes,
        Arr.dedupe,
      );
      return (
        roles.length >= SEVERAL_ROLES &&
        Arr.isReadonlyArrayNonEmpty(Arr.intersection(roles, POSITIONS))
      );
    }),
  );
};
