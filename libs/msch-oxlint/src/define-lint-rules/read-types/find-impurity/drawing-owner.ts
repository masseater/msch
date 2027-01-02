import { memberSegmentOf, unwrapExpression } from "@r_masseater/msch-workspace/read-estree";
import { Array as Arr, Option, Predicate, pipe } from "effect";
import { SymbolFlags } from "tsrs/sync";
import type { Symbol as TypeSymbol } from "tsrs/sync";
import type { ESTree } from "vite-plus/lint/plugins";

import { nameOf } from "#/define-lint-rules/autofix.ts";
import { originOf } from "#/define-lint-rules/read-types/declared-outside.ts";
import { isOfFunction } from "#/define-lint-rules/read-types/variable-references.ts";
import type { References, Variable } from "#/define-lint-rules/read-types/variable-references.ts";
import type { ParserServices } from "#/define-lint-rules/typed-rule.ts";

import { isDrawingSymbol, isDrawn } from "./drawing-types.ts";

/** @hime5 msch.drawing-owner.owner */
export type Owner = "drawing" | "given" | "hidden" | "local";

/** @hime5 msch.drawing-owner.source */
type Source = ESTree.Node | Owner;

/** @hime5 msch.drawing-owner.element-readers */
const ELEMENT_READERS: readonly string[] = [
  "at",
  "find",
  "findLast",
  "get",
  "getOrInsert",
  "getOrInsertComputed",
  "pop",
  "shift",
  "subarray",
];

/** @hime5 msch.drawing-owner.prototype */
const PROTOTYPE = "prototype";

/** @hime5 msch.drawing-owner.fresh-values */
const FRESH_VALUES: readonly string[] = ["ArrayExpression", "NewExpression", "ObjectExpression"];

const symbolAt = (services: ParserServices, node: ESTree.Node): Option.Option<TypeSymbol> => {
  const { checker } = services.program.native;
  const found = services.esTreeNodeToTSNodeMap.get(node);
  return pipe(
    Option.fromNullishOr(checker.getSymbolAtLocation(found)),
    Option.map((symbol) => {
      if (symbol.flags === SymbolFlags.Alias) {
        return checker.getAliasedSymbol(symbol);
      }
      return symbol;
    }),
  );
};

export const isDrawingAt = (services: ParserServices, node: ESTree.Node): boolean =>
  Option.exists(symbolAt(services, node), isDrawingSymbol(services.program.native));

export const isOwnAt = (services: ParserServices, node: ESTree.Node): boolean =>
  Option.exists(
    symbolAt(services, node),
    (symbol) => originOf(services.program.native)(symbol) === "own",
  );

const isOnPrototype = (node: ESTree.Node): boolean =>
  node.type === "MemberExpression" &&
  (Option.contains(memberSegmentOf(node), PROTOTYPE) ||
    isOnPrototype(unwrapExpression(node.object)));

export const isDrawingMember = (services: ParserServices, node: ESTree.MemberExpression): boolean =>
  !node.computed && !isOnPrototype(node) && isDrawingAt(services, node.property);

const declaratorOf = ({ defs }: Variable): Option.Option<ESTree.VariableDeclarator> =>
  pipe(
    defs,
    Arr.findFirst(({ node }) =>
      Option.liftPredicate(node, (found) => found.type === "VariableDeclarator"),
    ),
  );

const keyOf = ({ properties }: ESTree.ObjectPattern, name: string): Option.Option<ESTree.Node> =>
  pipe(
    properties,
    Arr.findFirst((property) => {
      if (property.type === "Property" && Option.contains(nameOf(property.value), name)) {
        return Option.some(property.key);
      }
      return Option.none();
    }),
  );

const ownerWhen = (holds: boolean, owner: Owner, other: Owner): Owner => {
  if (holds) {
    return owner;
  }
  return other;
};

const memberSource = (services: ParserServices, node: ESTree.MemberExpression): Source => {
  if (isOnPrototype(node)) {
    return "hidden";
  }
  if (isDrawingMember(services, node)) {
    return "drawing";
  }
  return node.object;
};

const resultSource = (services: ParserServices, { callee }: ESTree.CallExpression): Source => {
  const called = unwrapExpression(callee);
  if (called.type !== "MemberExpression") {
    return ownerWhen(isOwnAt(services, called), "hidden", "local");
  }
  if (isDrawingMember(services, called)) {
    return "drawing";
  }
  if (
    pipe(
      memberSegmentOf(called),
      Option.exists((name) => Arr.contains(ELEMENT_READERS, name)),
    )
  ) {
    return called.object;
  }
  return ownerWhen(isOwnAt(services, called.property), "hidden", "local");
};

const declaredSource =
  (services: ParserServices, name: string) =>
  ({ id, init }: ESTree.VariableDeclarator): Source => {
    if (id.type === "ObjectPattern") {
      const { native } = services.program;
      const isDrawingKey = pipe(
        keyOf(id, name),
        Option.flatMap(nameOf),
        Option.flatMap((key) =>
          Option.fromNullishOr(
            native.checker.getPropertyOfType(services.getTypeAtLocation(id).native, key),
          ),
        ),
        Option.exists(isDrawingSymbol(native)),
      );
      return ownerWhen(isDrawingKey, "drawing", "hidden");
    }
    return init ?? "hidden";
  };

const sourceOf = (services: ParserServices, references: References, node: ESTree.Node): Source => {
  if (node.type === "MemberExpression") {
    return memberSource(services, node);
  }
  if (node.type === "CallExpression") {
    return resultSource(services, node);
  }
  if (node.type === "Identifier") {
    return pipe(
      references.variableOf(node),
      Option.filter(isOfFunction),
      Option.flatMap(declaratorOf),
      Option.match({
        onNone: (): Source => "hidden",
        onSome: declaredSource(services, node.name),
      }),
    );
  }
  return ownerWhen(Arr.contains(FRESH_VALUES, node.type), "local", "hidden");
};

const ownerOf = (services: ParserServices, references: References, node: ESTree.Node): Owner => {
  const source = sourceOf(services, references, unwrapExpression(node));
  if (Predicate.isString(source)) {
    return source;
  }
  return ownerOf(services, references, source);
};

export const changedOwner = (
  services: ParserServices,
  references: References,
  target: ESTree.Node,
): Owner => {
  const owner = ownerOf(services, references, target);
  if (
    owner === "hidden" &&
    !isOnPrototype(target) &&
    isDrawn(services.program.native)(services.getTypeAtLocation(target).native)
  ) {
    return "drawing";
  }
  return owner;
};
