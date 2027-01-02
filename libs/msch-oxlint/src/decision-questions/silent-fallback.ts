import { memberSegmentOf } from "@r_masseater/msch-workspace/read-estree";
import { Array as Arr, Option, Predicate, pipe } from "effect";
import type { ESTree } from "vite-plus/lint/plugins";

import { nodesAround, someNodeIn } from "./node-search.ts";

/** @hime5 msch.silent-fallback.flattening-calls */
const FLATTENING: readonly string[] = [
  "Effect.mapError",
  "Effect.try",
  "Effect.tryPromise",
  "Schema.decodeOption",
  "Schema.decodeUnknownOption",
];

/** @hime5 msch.silent-fallback.recovering-calls */
const RECOVERING: readonly string[] = [
  "Effect.catch",
  "Effect.catchCause",
  "Effect.catchTag",
  "Effect.catchTags",
  "Effect.orElseSucceed",
  "Option.getOrElse",
];

/** @hime5 msch.silent-fallback.absent-values */
const ABSENT: readonly string[] = ["Effect.succeedNone", "Option.none"];

/** @hime5 msch.silent-fallback.optional-result */
const OPTIONAL: readonly string[] = ["Effect.option"];

/** @hime5 msch.silent-fallback.success */
const SUCCESS = "Effect.succeed";

const qualifiedName = (node: ESTree.Node): Option.Option<string> => {
  if (node.type !== "MemberExpression" || node.object.type !== "Identifier") {
    return Option.none();
  }
  const { name } = node.object;
  return pipe(
    memberSegmentOf(node),
    Option.map((member) => `${name}.${member}`),
  );
};

const isNamed =
  (names: readonly string[]) =>
  (node: ESTree.Node): boolean =>
    Option.exists(qualifiedName(node), (name) => Arr.contains(names, name));

const isEmptyLiteral = (node: ESTree.Node): boolean => {
  if (node.type === "ArrayExpression") {
    return Arr.isReadonlyArrayEmpty(node.elements);
  }
  if (node.type === "ObjectExpression") {
    return Arr.isReadonlyArrayEmpty(node.properties);
  }
  return (
    node.type === "Literal" && (node.value === "" || node.value === false || node.value === null)
  );
};

const isEmptyValue = (node: ESTree.Node): boolean => {
  if (node.type === "CallExpression") {
    return (
      isNamed(ABSENT)(node.callee) ||
      (isNamed([SUCCESS])(node.callee) && pipe(node.arguments, Arr.every(isEmptyValue)))
    );
  }
  return isNamed(ABSENT)(node) || isEmptyLiteral(node);
};

const answersEmpty = (node: ESTree.Node): boolean =>
  node.type === "ArrowFunctionExpression" && isEmptyValue(node.body);

const fallsBack = (node: ESTree.Node): boolean =>
  isNamed(OPTIONAL)(node) ||
  (node.type === "CallExpression" &&
    isNamed(RECOVERING)(node.callee) &&
    pipe(
      node.arguments,
      Arr.some((argument) => someNodeIn(argument, answersEmpty)),
    ));

const flattens = isNamed(FLATTENING);

const flatteningNames = (root: object): readonly string[] =>
  pipe(
    nodesAround(root),
    Arr.flatMap((node): readonly string[] => {
      if (
        node.type === "VariableDeclarator" &&
        node.id.type === "Identifier" &&
        Predicate.isNotNull(node.init) &&
        someNodeIn(node.init, flattens)
      ) {
        return [node.id.name];
      }
      return [];
    }),
  );

export const mayFallBackSilentlyIn = (root: object): boolean => {
  if (!someNodeIn(root, fallsBack)) {
    return false;
  }
  const names = flatteningNames(root);
  return someNodeIn(
    root,
    (node) => flattens(node) || (node.type === "Identifier" && Arr.contains(names, node.name)),
  );
};
