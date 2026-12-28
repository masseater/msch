import { Array as Arr, Effect, Option, Predicate, pipe } from "effect";
import { RolldownMagicString } from "rolldown";
import { Visitor, parse } from "rolldown/utils";
import type { ESTree } from "rolldown/utils";

/** @hime5 msch.mark-initializers.opening */
const OPENING = "/* @__PURE__ */ (() => (";

/** @hime5 msch.mark-initializers.closing */
const CLOSING = "))()";

/** @hime5 msch.mark-initializers.marked-code */
export interface MarkedCode {
  readonly code: string;
  readonly map: string;
}

type Span = Pick<ESTree.Expression, "start" | "end">;

const isInert = (node: ESTree.Node): boolean => {
  if (node.type === "UnaryExpression") {
    return node.argument.type === "Literal";
  }
  if (node.type === "ArrayExpression") {
    return pipe(node.elements, Arr.filter(Predicate.isNotNull), Arr.every(isInert));
  }
  if (node.type === "ObjectExpression") {
    return pipe(
      node.properties,
      Arr.every(
        (property) => property.type === "Property" && !property.computed && isInert(property.value),
      ),
    );
  }
  return (
    node.type === "ArrowFunctionExpression" ||
    node.type === "FunctionExpression" ||
    node.type === "Identifier" ||
    node.type === "Literal"
  );
};

const evaluatedIn = (node: ESTree.Expression | null): readonly Span[] =>
  pipe(
    Option.fromNullOr(node),
    Option.flatMap((held) => {
      if (held.type === "ClassExpression") {
        return Option.fromNullOr(held.superClass);
      }
      return Option.some(held);
    }),
    Option.filter(Predicate.not(isInert)),
    Option.toArray,
  );

const defaultExportInitializers = (
  declaration: ESTree.ExportDefaultDeclaration["declaration"],
): readonly Span[] => {
  if (declaration.type === "FunctionDeclaration" || declaration.type === "TSInterfaceDeclaration") {
    return [];
  }
  if (declaration.type === "ClassDeclaration") {
    return evaluatedIn(declaration.superClass);
  }
  return evaluatedIn(declaration);
};

const variableInitializers = (statement: ESTree.VariableDeclaration): readonly Span[] => {
  if (statement.kind === "using" || statement.kind === "await using") {
    return [];
  }
  return pipe(
    statement.declarations,
    Arr.flatMap(({ init }) => evaluatedIn(init)),
  );
};

const initializersOf = (
  statement: ESTree.Statement | ESTree.ModuleDeclaration,
): readonly Span[] => {
  if (statement.type === "VariableDeclaration") {
    return variableInitializers(statement);
  }
  if (statement.type === "ClassDeclaration") {
    return evaluatedIn(statement.superClass);
  }
  if (statement.type === "ExportNamedDeclaration" && statement.declaration !== null) {
    return initializersOf(statement.declaration);
  }
  if (statement.type === "ExportDefaultDeclaration") {
    return defaultExportInitializers(statement.declaration);
  }
  return [];
};

const isWithin =
  (inner: Span) =>
  (outer: Span): boolean =>
    outer.start <= inner.start && inner.end <= outer.end;

const awaitedAtTopLevel = (program: ESTree.Program): readonly Span[] => {
  const functions: Span[] = [];
  const awaited: Span[] = [];
  const enter = (node: Span): void => {
    functions.push(node);
  };
  new Visitor({
    ArrowFunctionExpression: enter,
    FunctionDeclaration: enter,
    FunctionExpression: enter,
    AwaitExpression: (node): void => {
      awaited.push(node);
    },
  }).visit(program);
  return pipe(
    awaited,
    Arr.filter((node) => !pipe(functions, Arr.some(isWithin(node)))),
  );
};

export const markInitializers = Effect.fn(function* markInitializers(file: string, code: string) {
  const { program } = yield* Effect.promise(() => parse(file, code));
  const awaited = awaitedAtTopLevel(program);
  const source = new RolldownMagicString(code);
  const marked = pipe(
    program.body,
    Arr.flatMap(initializersOf),
    Arr.filter(
      (initializer) =>
        !pipe(
          awaited,
          Arr.some((node) => isWithin(node)(initializer)),
        ),
    ),
  );
  for (const { start, end } of marked) {
    source.appendLeft(start, OPENING);
    source.appendRight(end, CLOSING);
  }
  return {
    code: source.toString(),
    map: source.generateMap({ source: file, hires: true }).toString(),
  } satisfies MarkedCode;
});
