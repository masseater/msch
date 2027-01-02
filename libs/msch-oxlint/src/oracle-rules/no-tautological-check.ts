import { childNodesOf, unwrapExpression } from "@r_masseater/msch-workspace/read-estree";
import { Array as Arr, Option, Predicate, pipe } from "effect";
import type { ESTree, Rule } from "vite-plus/lint/plugins";

import { memberChainOf, objectPropertyOf, patternBindingNames } from "./ast-walk.ts";
import type { Finding, FunctionNode } from "./ast-walk.ts";
import { collectFileDeclarations, isReferenceIdentifier, resolveLocalNode } from "./file-graph.ts";
import { optionsRuleOf } from "./options-rule.ts";

/** @hime5 msch.oracle-rules.no-tautological-check.actual-argument */
const ACTUAL_ARGUMENT = 0;

/** @hime5 msch.oracle-rules.no-tautological-check.vacant */
const VACANT = 0;

/** @hime5 msch.oracle-rules.no-tautological-check.expected-argument */
const EXPECTED_ARGUMENT = 1;

/** @hime5 msch.oracle-rules.no-tautological-check.observations-param */
const OBSERVATIONS_PARAM = 1;

/** @hime5 msch.oracle-rules.no-tautological-check.labeled-actual-argument */
const LABELED_ACTUAL_ARGUMENT = 2;

/** @hime5 msch.oracle-rules.no-tautological-check.model-param */
const MODEL_PARAM = 2;

/** @hime5 msch.oracle-rules.no-tautological-check.labeled-expected-argument */
const LABELED_EXPECTED_ARGUMENT = 3;

/** @hime5 msch.oracle-rules.no-tautological-check.check-params */
const CHECK_PARAMS = 3;

/** @hime5 msch.oracle-rules.no-tautological-check.check-slot */
const CHECK_SLOT = "check";

/** @hime5 msch.oracle-rules.no-tautological-check.differs-name */
const DIFFERS_NAME = "differs";

/** @hime5 msch.oracle-rules.no-tautological-check.expect-name */
const EXPECT_NAME = "expect";

/** @hime5 msch.oracle-rules.no-tautological-check.binary-ops */
const COMPARISON_OPS: readonly string[] = ["===", "!==", "==", "!=", "<", "<=", ">", ">="];

/** @hime5 msch.oracle-rules.no-tautological-check.expect-matchers */
const EXPECT_MATCHERS: readonly string[] = [
  "toBe",
  "toEqual",
  "toStrictEqual",
  "toMatchObject",
  "toContainEqual",
];

/** @hime5 msch.oracle-rules.no-tautological-check.two-arg-comparators */
const TWO_ARG_COMPARATORS: readonly string[] = [
  "isDeepStrictEqual",
  "assert.equal",
  "assert.strictEqual",
  "assert.deepEqual",
  "assert.deepStrictEqual",
  "Object.is",
  "Equal.equals",
];

/** @hime5 msch.oracle-rules.no-tautological-check.messages */
const MESSAGES = {
  identicalComparison:
    "Tautological comparison inside `check`: both compared expressions have identical normalized ASTs. Compare the observed value against the independent expected value.",
  unusedParams:
    "`check(plan, observations, expected)` must accept and reference both the observed trace/result parameter and the expected value parameter.",
} as const;

const canonicalLeafOf = (inner: ESTree.Node): Option.Option<string> => {
  if (inner.type === "Identifier") {
    return Option.some(`Id(${inner.name})`);
  }
  if (inner.type === "Literal") {
    return Option.some(`Lit(${typeof inner.value}:${String(inner.value)})`);
  }
  return Option.none();
};

const canonicalOperatorOf = (
  inner: ESTree.Node,
  serialize: (node: ESTree.Node) => string,
): Option.Option<string> => {
  if (inner.type === "BinaryExpression" || inner.type === "LogicalExpression") {
    return Option.some(
      `${inner.type}(${inner.operator},${serialize(inner.left)},${serialize(inner.right)})`,
    );
  }
  if (inner.type === "UnaryExpression") {
    return Option.some(`Unary(${inner.operator},${serialize(inner.argument)})`);
  }
  if (inner.type === "MemberExpression") {
    return Option.some(
      `Member(${String(inner.computed)},${serialize(inner.object)},${serialize(inner.property)})`,
    );
  }
  if (inner.type === "CallExpression") {
    const args = pipe(inner.arguments, Arr.map(serialize), Arr.join(","));
    return Option.some(`Call(${serialize(inner.callee)},[${args}])`);
  }
  return Option.none();
};

const canonicalAstOf = (node: ESTree.Node): string => {
  const inner = unwrapExpression(node);
  const direct = Option.orElse(canonicalLeafOf(inner), () =>
    canonicalOperatorOf(inner, canonicalAstOf),
  );
  return Option.getOrElse(direct, () => {
    const children = pipe(childNodesOf(inner), Arr.map(canonicalAstOf), Arr.join(","));
    return `${inner.type}(${children})`;
  });
};

const extractExpectSubject = (callee: ESTree.Node): Option.Option<ESTree.Node> => {
  let current = unwrapExpression(callee);
  while (current.type === "MemberExpression") {
    current = unwrapExpression(current.object);
  }
  if (
    current.type === "CallExpression" &&
    current.callee.type === "Identifier" &&
    current.callee.name === EXPECT_NAME
  ) {
    return Arr.head(current.arguments);
  }
  return Option.none();
};

const argPairAt = (
  args: readonly ESTree.Node[],
  leftIndex: number,
  rightIndex: number,
): Option.Option<readonly [ESTree.Node, ESTree.Node]> =>
  Option.all([Arr.get(args, leftIndex), Arr.get(args, rightIndex)]);

const expectMatcherPairOf = (
  callee: ESTree.Node,
  args: readonly ESTree.Node[],
): Option.Option<readonly [ESTree.Node, ESTree.Node]> => {
  if (callee.type !== "MemberExpression" || callee.computed) {
    return Option.none();
  }
  if (
    callee.property.type !== "Identifier" ||
    !Arr.contains(EXPECT_MATCHERS, callee.property.name)
  ) {
    return Option.none();
  }
  return Option.all([extractExpectSubject(callee), Arr.head(args)]);
};

const callComparedPairOf = (
  node: ESTree.CallExpression,
): Option.Option<readonly [ESTree.Node, ESTree.Node]> => {
  const callee = unwrapExpression(node.callee);
  if (callee.type === "Identifier" && callee.name === DIFFERS_NAME) {
    return argPairAt(node.arguments, LABELED_ACTUAL_ARGUMENT, LABELED_EXPECTED_ARGUMENT);
  }
  const dotted = pipe(memberChainOf(callee), Arr.join("."));
  if (Arr.contains(TWO_ARG_COMPARATORS, dotted)) {
    return argPairAt(node.arguments, ACTUAL_ARGUMENT, EXPECTED_ARGUMENT);
  }
  return expectMatcherPairOf(callee, node.arguments);
};

const comparedPairOf = (node: ESTree.Node): Option.Option<readonly [ESTree.Node, ESTree.Node]> => {
  if (node.type === "BinaryExpression" && Arr.contains(COMPARISON_OPS, node.operator)) {
    return Option.some([node.left, node.right]);
  }
  if (node.type === "CallExpression") {
    return callComparedPairOf(node);
  }
  return Option.none();
};

const collectReferencedNames = (body: ESTree.Node): ReadonlySet<string> => {
  const names = new Set<string>();
  const stack: ESTree.Node[] = [body];
  while (stack.length > VACANT) {
    const current = stack.pop();
    if (Predicate.isNotUndefined(current)) {
      if (current.type === "Identifier" && isReferenceIdentifier(current)) {
        names.add(current.name);
      }
      stack.push(...childNodesOf(current));
    }
  }
  return names;
};

const paramNamesAt = (params: readonly ESTree.Node[], index: number): readonly string[] =>
  Option.match(Arr.get(params, index), {
    onNone: (): readonly string[] => [],
    onSome: patternBindingNames,
  });

const usesParam = (
  { params }: FunctionNode,
  index: number,
  referenced: ReadonlySet<string>,
): boolean =>
  pipe(
    paramNamesAt(params, index),
    Arr.some((name) => referenced.has(name)),
  );

const unusedParamsIn = (fn: FunctionNode): readonly Finding[] => {
  const referenced = collectReferencedNames(fn.body);
  if (
    fn.params.length >= CHECK_PARAMS &&
    usesParam(fn, OBSERVATIONS_PARAM, referenced) &&
    usesParam(fn, MODEL_PARAM, referenced)
  ) {
    return [];
  }
  return [{ node: fn, message: MESSAGES.unusedParams }];
};

const comparesWithItself = (node: ESTree.Node): boolean =>
  Option.exists(
    comparedPairOf(node),
    ([left, right]) => canonicalAstOf(left) === canonicalAstOf(right),
  );

const tautologiesIn = (body: ESTree.Node): readonly Finding[] => {
  const found: Finding[] = [];
  const stack: ESTree.Node[] = [body];
  while (stack.length > VACANT) {
    const current = stack.pop();
    if (Predicate.isNotUndefined(current)) {
      if (comparesWithItself(current)) {
        found.push({ node: current, message: MESSAGES.identicalComparison });
      }
      stack.push(...childNodesOf(current));
    }
  }
  return found;
};

const isFunctionNode = (node: ESTree.Node): node is FunctionNode =>
  node.type === "ArrowFunctionExpression" ||
  node.type === "FunctionExpression" ||
  node.type === "FunctionDeclaration";

/** @hime5 msch.oracle-rules.no-tautological-check.rule */
export const noTautologicalCheck: Rule = optionsRuleOf((program) => {
  const declarations = collectFileDeclarations(program);
  return (options) =>
    pipe(
      objectPropertyOf(options, CHECK_SLOT),
      Option.map(({ value }) => resolveLocalNode(declarations, value)),
      Option.filter(isFunctionNode),
      Option.toArray,
      Arr.flatMap((fn) => Arr.appendAll(unusedParamsIn(fn), tautologiesIn(fn.body))),
    );
});
