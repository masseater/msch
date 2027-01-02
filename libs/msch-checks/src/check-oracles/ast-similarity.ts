import { TS_WRAPPER_TYPES } from "@r_masseater/msch-vocabulary";
import { Array as Arr, Number as Num, Option, Predicate, Record as Rec, pipe } from "effect";

import { isAstNode, stringField } from "./oracle-workspaces.ts";
import type { AstNode } from "./oracle-workspaces.ts";

/** @hime5 msch.ast-similarity.shingle-size */
const SHINGLE_SIZE = 3;

/** @hime5 msch.ast-similarity.unrelated */
const UNRELATED = 0;

/** @hime5 msch.ast-similarity.start */
const START = 0;

/** @hime5 msch.ast-similarity.vacant */
const VACANT = 0;

/** @hime5 msch.ast-similarity.nothing */
const NOTHING = 0;

/** @hime5 msch.ast-similarity.same */
const SAME = 1;

/** @hime5 msch.ast-similarity.step */
const STEP = 1;

/** @hime5 msch.ast-similarity.shingle-reach */
const SHINGLE_REACH = 2;

/** @hime5 msch.ast-similarity.branch-loop-types */
const BRANCH_LOOP_TYPES = new Set([
  "IfStatement",
  "ConditionalExpression",
  "SwitchCase",
  "ForStatement",
  "ForInStatement",
  "ForOfStatement",
  "WhileStatement",
  "DoWhileStatement",
  "LogicalExpression",
]);

/** @hime5 msch.ast-similarity.operator-types */
const OPERATOR_TYPES = new Set([
  "BinaryExpression",
  "UnaryExpression",
  "LogicalExpression",
  "AssignmentExpression",
  "UpdateExpression",
]);

/** @hime5 msch.ast-similarity.wrapper-types */
const WRAPPER_TYPES: ReadonlySet<string> = new Set(TS_WRAPPER_TYPES);

/** @hime5 msch.ast-similarity.skipped-types */
const SKIPPED_TYPES = new Set([
  "TSTypeAnnotation",
  "TSTypeParameterDeclaration",
  "TSTypeParameterInstantiation",
  "TSInterfaceDeclaration",
  "TSTypeAliasDeclaration",
]);

/** @hime5 msch.ast-similarity.skipped-keys */
const SKIPPED_KEYS = new Set([
  "type",
  "start",
  "end",
  "loc",
  "range",
  "raw",
  "operator",
  "optional",
  "async",
  "generator",
  "typeAnnotation",
  "returnType",
  "typeParameters",
  "typeArguments",
]);

/** @hime5 msch.ast-similarity.similarity-result */
export interface SimilarityResult {
  readonly branches: number;
  readonly similarity: number;
}

const isNamedIdentifier = (node: unknown, expected: string): boolean =>
  isAstNode(node) && node["type"] === "Identifier" && node["name"] === expected;

const isMatchMember = (callee: unknown): boolean => {
  if (!isAstNode(callee) || callee["type"] !== "MemberExpression") {
    return false;
  }
  if (isNamedIdentifier(callee["object"], "Match")) {
    return true;
  }
  return callee["computed"] !== true && isNamedIdentifier(callee["property"], "match");
};

const isMatchCall = (node: AstNode): boolean =>
  node["type"] === "CallExpression" && isMatchMember(node["callee"]);

const astChildren = (node: AstNode): readonly unknown[] =>
  pipe(
    Rec.toEntries(node),
    Arr.filter(([key]) => !SKIPPED_KEYS.has(key)),
    Arr.map(([, value]) => value),
  );

const ownBranchWeight = (node: AstNode, kind: Option.Option<string>): number => {
  if (Option.isSome(kind) && (BRANCH_LOOP_TYPES.has(kind.value) || isMatchCall(node))) {
    return SAME;
  }
  return UNRELATED;
};

export const countBranchAndLoopNodes = (node: unknown): number => {
  if (Arr.isArray(node)) {
    return Num.sumAll(pipe(node, Arr.map(countBranchAndLoopNodes)));
  }
  if (!isAstNode(node)) {
    return UNRELATED;
  }
  const kind = stringField(node, "type");
  if (Option.isSome(kind) && SKIPPED_TYPES.has(kind.value)) {
    return UNRELATED;
  }
  const childCount = Num.sumAll(pipe(astChildren(node), Arr.map(countBranchAndLoopNodes)));
  return ownBranchWeight(node, kind) + childCount;
};

const literalToken = (value: unknown): string => {
  if (value === null) {
    return "LIT:null";
  }
  return `LIT:${typeof value}`;
};

const operatorTokenOf = (node: AstNode, kind: string): string => {
  if (!OPERATOR_TYPES.has(kind)) {
    return kind;
  }
  return Option.match(stringField(node, "operator"), {
    onNone: () => kind,
    onSome: (operator) => `${kind}:${operator}`,
  });
};

const nodeTokensOf = (
  node: AstNode,
  kind: string,
  recurse: (child: unknown) => readonly string[],
): readonly string[] => {
  if (SKIPPED_TYPES.has(kind)) {
    return [];
  }
  if (WRAPPER_TYPES.has(kind)) {
    return recurse(node["expression"]);
  }
  if (kind === "Identifier") {
    return ["ID"];
  }
  if (kind === "Literal") {
    return [literalToken(node["value"])];
  }
  return [operatorTokenOf(node, kind), ...pipe(astChildren(node), Arr.flatMap(recurse))];
};

export const normalizedTokens = (node: unknown): readonly string[] => {
  if (Arr.isArray(node)) {
    return pipe(node, Arr.flatMap(normalizedTokens));
  }
  if (!isAstNode(node)) {
    return [];
  }
  return Option.match(stringField(node, "type"), {
    onNone: (): readonly string[] => [],
    onSome: (kind) => nodeTokensOf(node, kind, normalizedTokens),
  });
};

const shingleAt = (tokens: readonly string[], idx: number): Option.Option<string> => {
  const first = Arr.get(tokens, idx);
  const second = Arr.get(tokens, idx + STEP);
  const third = Arr.get(tokens, idx + SHINGLE_REACH);
  if (Option.isSome(first) && Option.isSome(second) && Option.isSome(third)) {
    return Option.some(`${first.value}|${second.value}|${third.value}`);
  }
  return Option.none();
};

export const shinglesOf = (tokens: readonly string[]): ReadonlySet<string> => {
  if (tokens.length < SHINGLE_SIZE) {
    return new Set(tokens);
  }
  const indices = Arr.range(START, tokens.length - SHINGLE_SIZE);
  return new Set(
    pipe(
      indices,
      Arr.map((idx) => shingleAt(tokens, idx)),
      Arr.getSomes,
    ),
  );
};

export const jaccardSimilarity = (
  left: ReadonlySet<string>,
  right: ReadonlySet<string>,
): number => {
  if (left.size === VACANT && right.size === VACANT) {
    return UNRELATED;
  }
  const intersection = pipe(
    Arr.fromIterable(left),
    Arr.filter((item) => right.has(item)),
  ).length;
  const union = left.size + right.size - intersection;
  if (union === NOTHING) {
    return UNRELATED;
  }
  return intersection / union;
};

export const unwrapFunctionBody = (node: unknown): unknown => {
  if (!isAstNode(node)) {
    return node;
  }
  const { body } = node;
  if (Predicate.isReadonlyObject(body)) {
    return body;
  }
  return node;
};

export const astSimilarity = (prodNode: unknown, modelNode: unknown): SimilarityResult => {
  const prodBody = unwrapFunctionBody(prodNode);
  const modelBody = unwrapFunctionBody(modelNode);
  const branches = countBranchAndLoopNodes(prodBody);
  const prodShingles = shinglesOf(normalizedTokens(prodBody));
  const modelShingles = shinglesOf(normalizedTokens(modelBody));
  return {
    branches,
    similarity: jaccardSimilarity(prodShingles, modelShingles),
  };
};
