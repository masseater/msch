import { TS_WRAPPER_TYPES } from "@r_masseater/msch-vocabulary";
import { Array as Arr, Option, Predicate, pipe } from "effect";
import type { ESTree } from "vite-plus/lint/plugins";

/** @hime5 msch.oracle-rules.static-values.zero */
const ZERO = 0;

/** @hime5 msch.oracle-rules.static-values.wrapper-set */
const WRAPPER_SET: ReadonlySet<string> = new Set(TS_WRAPPER_TYPES);

type WrapperNode = Extract<ESTree.Node, { readonly type: (typeof TS_WRAPPER_TYPES)[number] }>;

const isWrapperNode = (node: ESTree.Node): node is WrapperNode => WRAPPER_SET.has(node.type);

const unwrapOnce = (node: ESTree.Node): Option.Option<ESTree.Node> => {
  if (isWrapperNode(node)) {
    return Option.some(node.expression);
  }
  return Option.none();
};

export const unwrapExpression = (node: ESTree.Node): ESTree.Node => {
  let current = node;
  let next = unwrapOnce(current);
  while (Option.isSome(next)) {
    current = next.value;
    next = unwrapOnce(current);
  }
  return current;
};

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

export const staticNumberOf = (
  node: ESTree.Node,
  constNumbers?: ReadonlyMap<string, number>,
): Option.Option<number> => {
  const inner = unwrapExpression(node);
  if (inner.type === "Literal" && Predicate.isNumber(inner.value)) {
    return Option.some(inner.value);
  }
  if (inner.type === "Identifier" && Predicate.isNotUndefined(constNumbers)) {
    return Option.fromUndefinedOr(constNumbers.get(inner.name));
  }
  if (inner.type === "UnaryExpression" && (inner.operator === "-" || inner.operator === "+")) {
    return pipe(
      staticNumberOf(inner.argument, constNumbers),
      Option.map((value) => {
        if (inner.operator === "-") {
          return -value;
        }
        return value;
      }),
    );
  }
  return Option.none();
};

const constEntriesOf = (
  statement: ESTree.Program["body"][number],
  bindings: ReadonlyMap<string, number>,
): readonly (readonly [string, number])[] => {
  if (statement.type !== "VariableDeclaration" || statement.kind !== "const") {
    return [];
  }
  const entries: (readonly [string, number])[] = [];
  for (const declarator of statement.declarations) {
    if (declarator.id.type === "Identifier" && Predicate.isNotNullish(declarator.init)) {
      const resolved = staticNumberOf(declarator.init, bindings);
      if (Option.isSome(resolved)) {
        entries.push([declarator.id.name, resolved.value]);
      }
    }
  }
  return entries;
};

export const collectConstNumbers = (program: ESTree.Program): ReadonlyMap<string, number> => {
  const bindings = new Map<string, number>();
  for (const statement of program.body) {
    for (const [name, value] of constEntriesOf(statement, bindings)) {
      bindings.set(name, value);
    }
  }
  return bindings;
};
