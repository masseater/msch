import { childrenOf, literalOf, propertyValue } from "@r_masseater/msch-workspace/workspace";
import { Array as Arr, Option, Predicate, pipe } from "effect";

import { isAstNode, numberField, stringField } from "./oracle-workspaces.ts";
import type { AstNode } from "./oracle-workspaces.ts";

/** @hime5 msch.oracle-ast.start */
const START = 0;

/** @hime5 msch.oracle-ast.head-index */
const HEAD_INDEX = 0;

/** @hime5 msch.oracle-ast.oracle-call */
export interface OracleCall {
  readonly owns: readonly string[];
  readonly modelNode: AstNode;
  readonly modelOffset: number;
}

/** @hime5 msch.oracle-ast.function-types */
const FUNCTION_TYPES: readonly string[] = [
  "FunctionDeclaration",
  "FunctionExpression",
  "ArrowFunctionExpression",
];

const isFunctionNode = Predicate.compose(isAstNode, (node): node is AstNode =>
  Option.exists(stringField(node, "type"), (type) => Arr.contains(FUNCTION_TYPES, type)),
);

const functionInArgs = (
  args: readonly unknown[],
  extractFn: (init: unknown) => Option.Option<AstNode>,
): Option.Option<AstNode> => {
  const direct = pipe(args, Arr.findFirst(isFunctionNode));
  if (Option.isSome(direct)) {
    return direct;
  }
  return pipe(args, Arr.map(extractFn), Arr.getSomes, Arr.head);
};

const extractFunctionFromInit = (init: unknown): Option.Option<AstNode> => {
  if (isFunctionNode(init)) {
    return Option.some(init);
  }
  if (!isAstNode(init) || init["type"] !== "CallExpression") {
    return Option.none();
  }
  const { arguments: args, callee } = init;
  if (Arr.isArray(args)) {
    const fromArgs = functionInArgs(args, extractFunctionFromInit);
    if (Option.isSome(fromArgs)) {
      return fromArgs;
    }
  }
  return extractFunctionFromInit(callee);
};

const variableDeclaratorEntry = (decl: unknown): Option.Option<readonly [string, AstNode]> => {
  if (!isAstNode(decl)) {
    return Option.none();
  }
  const { id, init } = decl;
  if (!isAstNode(id) || id["type"] !== "Identifier") {
    return Option.none();
  }
  const name = stringField(id, "name");
  const fnNode = extractFunctionFromInit(init);
  if (Option.isSome(name) && Option.isSome(fnNode)) {
    return Option.some([name.value, fnNode.value] as const);
  }
  return Option.none();
};

const functionDeclarationEntries = (stmt: AstNode): readonly (readonly [string, AstNode])[] => {
  const { id } = stmt;
  if (!isAstNode(id)) {
    return [];
  }
  return Option.match(stringField(id, "name"), {
    onNone: (): readonly (readonly [string, AstNode])[] => [],
    onSome: (name) => [[name, stmt] as const],
  });
};

const declarationEntries = (
  stmt: AstNode,
  kind: string,
): readonly (readonly [string, AstNode])[] => {
  if (kind === "FunctionDeclaration") {
    return functionDeclarationEntries(stmt);
  }
  if (kind === "VariableDeclaration" && Arr.isArray(stmt["declarations"])) {
    return pipe(stmt["declarations"], Arr.map(variableDeclaratorEntry), Arr.getSomes);
  }
  return [];
};

const statementEntries = (stmt: unknown): readonly (readonly [string, AstNode])[] => {
  if (!isAstNode(stmt)) {
    return [];
  }
  const kind = stringField(stmt, "type");
  if (Option.isNone(kind)) {
    return [];
  }
  if (kind.value === "ExportNamedDeclaration") {
    return statementEntries(stmt["declaration"]);
  }
  if (kind.value === "ExportDefaultDeclaration") {
    return Option.match(extractFunctionFromInit(stmt["declaration"]), {
      onNone: (): readonly (readonly [string, AstNode])[] => [],
      onSome: (fnNode) => [["default", fnNode] as const],
    });
  }
  return declarationEntries(stmt, kind.value);
};

export const collectDeclaredFunctions = (program: AstNode): ReadonlyMap<string, AstNode> => {
  const { body } = program;
  if (!Arr.isArray(body)) {
    return new Map<string, AstNode>();
  }
  return new Map<string, AstNode>(pipe(body, Arr.flatMap(statementEntries)));
};

const isOraclePropertyCallee = (callee: unknown): boolean => {
  if (!isAstNode(callee)) {
    return false;
  }
  if (callee["type"] === "Identifier") {
    return callee["name"] === "oracleProperty";
  }
  if (callee["type"] === "MemberExpression" && callee["computed"] !== true) {
    const { property } = callee;
    return (
      isAstNode(property) &&
      property["type"] === "Identifier" &&
      property["name"] === "oracleProperty"
    );
  }
  return false;
};

const extractOwnsStrings = (configObject: unknown): readonly string[] => {
  const ownsNode = propertyValue("owns")(configObject);
  if (Option.isNone(ownsNode)) {
    return [];
  }
  const lit = literalOf(ownsNode.value);
  if (Option.isNone(lit) || !Arr.isArray(lit.value)) {
    return [];
  }
  return pipe(
    lit.value,
    Arr.map((item) => {
      if (Predicate.isString(item)) {
        return Option.some(item);
      }
      return Option.none<string>();
    }),
    Arr.getSomes,
  );
};

/** @hime5 msch.oracle-ast.single-statement */
const SINGLE_STATEMENT = 1;

const bodyExpressionOf = (fnNode: AstNode): unknown => {
  const { body } = fnNode;
  if (
    isAstNode(body) &&
    body["type"] === "BlockStatement" &&
    Arr.isArray(body["body"]) &&
    body["body"].length === SINGLE_STATEMENT
  ) {
    const firstStmt = Arr.head(body["body"]);
    if (
      Option.isSome(firstStmt) &&
      isAstNode(firstStmt.value) &&
      firstStmt.value["type"] === "ReturnStatement"
    ) {
      return firstStmt.value["argument"];
    }
  }
  return body;
};

const forwardedCalleeName = (fnNode: AstNode): Option.Option<string> => {
  const expr = bodyExpressionOf(fnNode);
  if (!isAstNode(expr) || expr["type"] !== "CallExpression") {
    return Option.none();
  }
  const { callee } = expr;
  if (isAstNode(callee) && callee["type"] === "Identifier") {
    return stringField(callee, "name");
  }
  return Option.none();
};

const nextForwardedTarget = (
  current: AstNode,
  localFunctions: ReadonlyMap<string, AstNode>,
  visited: ReadonlySet<string>,
): Option.Option<readonly [string, AstNode]> =>
  pipe(
    forwardedCalleeName(current),
    Option.filter((name) => !visited.has(name)),
    Option.flatMap((name) =>
      Option.map(Option.fromNullishOr(localFunctions.get(name)), (target) => [name, target]),
    ),
  );

const unwrapForwardingFunction = (
  initial: AstNode,
  localFunctions: ReadonlyMap<string, AstNode>,
): AstNode => {
  const visited = new Set<string>();
  let current = initial;
  let next = nextForwardedTarget(current, localFunctions, visited);
  while (Option.isSome(next)) {
    const [name, target] = next.value;
    visited.add(name);
    current = target;
    next = nextForwardedTarget(current, localFunctions, visited);
  }
  return current;
};

const resolveModelFunction = (
  modelValue: unknown,
  localFunctions: ReadonlyMap<string, AstNode>,
): Option.Option<AstNode> => {
  const direct = extractFunctionFromInit(modelValue);
  if (Option.isSome(direct)) {
    return Option.some(unwrapForwardingFunction(direct.value, localFunctions));
  }
  if (isAstNode(modelValue) && modelValue["type"] === "Identifier") {
    return pipe(
      stringField(modelValue, "name"),
      Option.flatMap((name) => Option.fromNullishOr(localFunctions.get(name))),
      Option.map((fnNode) => unwrapForwardingFunction(fnNode, localFunctions)),
    );
  }
  return Option.none();
};

const offsetOf = (node: unknown): number => {
  if (!isAstNode(node)) {
    return START;
  }
  return Option.getOrElse(numberField(node, "start"), () => START);
};

const oracleCallFromNode = (
  node: AstNode,
  localFunctions: ReadonlyMap<string, AstNode>,
): Option.Option<OracleCall> => {
  if (node["type"] !== "CallExpression" || !isOraclePropertyCallee(node["callee"])) {
    return Option.none();
  }
  const { arguments: args } = node;
  if (!Arr.isArray(args)) {
    return Option.none();
  }
  return pipe(
    Arr.get(args, HEAD_INDEX),
    Option.flatMap((firstArg) => {
      const owns = extractOwnsStrings(firstArg);
      const modelProp = propertyValue("model")(firstArg);
      if (!Arr.isReadonlyArrayNonEmpty(owns) || Option.isNone(modelProp)) {
        return Option.none();
      }
      return Option.map(resolveModelFunction(modelProp.value, localFunctions), (modelNode) => ({
        owns,
        modelNode,
        modelOffset: offsetOf(modelProp.value),
      }));
    }),
  );
};

export const collectOracleCalls = (
  node: unknown,
  localFunctions: ReadonlyMap<string, AstNode>,
): readonly OracleCall[] => {
  if (Arr.isArray(node)) {
    return pipe(
      node,
      Arr.flatMap((item) => collectOracleCalls(item, localFunctions)),
    );
  }
  if (!isAstNode(node)) {
    return [];
  }
  const own = Option.toArray(oracleCallFromNode(node, localFunctions));
  const nested = pipe(
    childrenOf(node),
    Arr.flatMap((child) => collectOracleCalls(child, localFunctions)),
  );
  return [...own, ...nested];
};
