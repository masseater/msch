import { Array as Arr, Option, pipe } from "effect";
import { isExpression } from "tsrs/ast/is";
import type { Type } from "tsrs/sync";
import type { ESTree } from "vite-plus/lint/plugins";

import { nameOf } from "#/define-lint-rules/autofix.ts";
import type { FunctionNode } from "#/define-lint-rules/body-nodes.ts";
import type { ParserServices } from "#/define-lint-rules/typed-rule.ts";

import { declarationOrigin } from "./declared-outside.ts";
import { membersOf, propertyType } from "./effect-types.ts";

export const contextualType = (services: ParserServices, node: ESTree.Node): Option.Option<Type> =>
  pipe(
    Option.liftPredicate(services.esTreeNodeToTSNodeMap.get(node), isExpression),
    Option.flatMap((found) =>
      Option.fromNullishOr(services.program.native.checker.getContextualType(found)),
    ),
  );

const expectedAt = (services: ParserServices, node: ESTree.Node): readonly Type[] =>
  pipe(
    contextualType(services, node),
    Option.map(membersOf),
    Option.getOrElse((): readonly Type[] => []),
  );

const expectedOf = (services: ParserServices, node: FunctionNode): readonly Type[] => {
  const { parent } = node;
  if (parent.type !== "Property" || !parent.method) {
    return expectedAt(services, node);
  }
  return pipe(
    nameOf(parent.key),
    Option.map((name) =>
      pipe(
        expectedAt(services, parent.parent),
        Arr.map(propertyType(services.program.native.checker, name)),
        Arr.getSomes,
        Arr.flatMap(membersOf),
      ),
    ),
    Option.getOrElse((): readonly Type[] => []),
  );
};

export const isTypedOutside =
  (services: ParserServices) =>
  (node: FunctionNode): boolean =>
    pipe(
      expectedOf(services, node),
      Arr.flatMap((type) => type.getCallSignatures()),
      Arr.map(({ declaration }) => Option.fromNullishOr(declaration)),
      Arr.getSomes,
      Arr.some((declaration) => declarationOrigin(services.program.native)(declaration) !== "own"),
    );
