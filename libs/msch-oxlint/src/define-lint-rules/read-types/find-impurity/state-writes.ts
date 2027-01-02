import { memberSegmentOf, unwrapExpression } from "@r_masseater/msch-workspace/read-estree";
import { Array as Arr, Option, Predicate, Record as Rec, String as Str, pipe } from "effect";
import type { Type } from "tsrs/sync";
import type { ESTree } from "vite-plus/lint/plugins";

import { isDeclaredIn } from "#/define-lint-rules/read-types/declared-outside.ts";
import { membersOf } from "#/define-lint-rules/read-types/effect-types.ts";
import { memberOf } from "#/define-lint-rules/recovery-call.ts";
import type { ParserServices } from "#/define-lint-rules/typed-rule.ts";

/** @hime5 msch.state-writes.array-writers */
const ARRAY_WRITERS = [
  "copyWithin",
  "fill",
  "pop",
  "push",
  "reverse",
  "shift",
  "sort",
  "splice",
  "unshift",
];

/** @hime5 msch.state-writes.collection-writers */
const COLLECTION_WRITERS: Readonly<Record<string, readonly string[]>> = {
  Map: ["clear", "delete", "getOrInsert", "getOrInsertComputed", "set"],
  Set: ["add", "clear", "delete"],
  Array: ARRAY_WRITERS,
};

/** @hime5 msch.state-writes.typed-array-suffix */
const TYPED_ARRAY_SUFFIX = "Array";

/** @hime5 msch.state-writes.typed-array-writers */
const TYPED_ARRAY_WRITERS: readonly string[] = [...ARRAY_WRITERS, "set"];

/** @hime5 msch.state-writes.object-writers */
const OBJECT_WRITERS: readonly string[] = [
  "assign",
  "defineProperties",
  "defineProperty",
  "deleteProperty",
  "set",
  "setPrototypeOf",
];

const assignedIn = (target: ESTree.Node): readonly ESTree.Node[] => {
  if (target.type === "ArrayPattern") {
    const elements: readonly (ESTree.Node | null)[] = target.elements;
    return pipe(elements, Arr.filter(Predicate.isNotNull), Arr.flatMap(assignedIn));
  }
  if (target.type === "ObjectPattern") {
    return pipe(
      target.properties,
      Arr.flatMap((property) => {
        if (property.type === "RestElement") {
          return assignedIn(property.argument);
        }
        return assignedIn(property.value);
      }),
    );
  }
  if (target.type === "AssignmentPattern") {
    return assignedIn(target.left);
  }
  if (target.type === "RestElement") {
    return assignedIn(target.argument);
  }
  return [unwrapExpression(target)];
};

const writersOf = (name: string): readonly string[] =>
  pipe(
    Rec.get(COLLECTION_WRITERS, name),
    Option.getOrElse((): readonly string[] => {
      if (Str.endsWith(TYPED_ARRAY_SUFFIX)(name)) {
        return TYPED_ARRAY_WRITERS;
      }
      return [];
    }),
  );

const isWriterOf =
  (services: ParserServices, method: string) =>
  (type: Type): boolean => {
    const { checker } = services.program.native;
    if (type.isTupleType() || checker.isArrayType(type)) {
      return Arr.contains(ARRAY_WRITERS, method);
    }
    return (
      isDeclaredIn(services.program.native, "builtin")(type) &&
      pipe(
        Option.fromNullishOr(type.getSymbol()),
        Option.exists(({ name }) => Arr.contains(writersOf(name), method)),
      )
    );
  };

const calledOn = (
  services: ParserServices,
  { callee, arguments: given }: ESTree.CallExpression,
): readonly ESTree.Node[] => {
  const called = unwrapExpression(callee);
  if (called.type !== "MemberExpression") {
    return [];
  }
  if (
    pipe(
      memberOf(["Object", "Reflect"])(called),
      Option.exists((name) => Arr.contains(OBJECT_WRITERS, name)),
    )
  ) {
    return pipe(Arr.head(given), Option.toArray);
  }
  return pipe(
    memberSegmentOf(called),
    Option.filter((method) =>
      pipe(
        membersOf(services.getTypeAtLocation(called.object).native),
        Arr.some(isWriterOf(services, method)),
      ),
    ),
    Option.as(called.object),
    Option.toArray,
  );
};

export const writtenBy =
  (services: ParserServices) =>
  (node: ESTree.Node): readonly ESTree.Node[] => {
    if (
      node.type === "AssignmentExpression" ||
      node.type === "ForInStatement" ||
      node.type === "ForOfStatement"
    ) {
      return assignedIn(node.left);
    }
    if (
      node.type === "UpdateExpression" ||
      (node.type === "UnaryExpression" && node.operator === "delete")
    ) {
      return [unwrapExpression(node.argument)];
    }
    if (node.type === "CallExpression") {
      return calledOn(services, node);
    }
    return [];
  };

export const rootOf = (node: ESTree.Node): ESTree.Node => {
  const inner = unwrapExpression(node);
  if (inner.type === "MemberExpression") {
    return rootOf(inner.object);
  }
  return inner;
};
