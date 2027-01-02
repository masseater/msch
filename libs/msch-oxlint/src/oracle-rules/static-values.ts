import { unwrapExpression } from "@r_masseater/msch-workspace/read-estree";
import { Option, pipe, Predicate } from "effect";
import type { ESTree } from "vite-plus/lint/plugins";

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
