import { memberSegmentOf } from "@r_masseater/msch-workspace/read-estree";
import { Array as Arr, Option, Predicate, pipe } from "effect";
import type { ESTree } from "vite-plus/lint/plugins";

import { nodesAround, someNodeIn } from "./node-search.ts";

/** @hime5 msch.silent-fallback.decoding-calls */
const DECODING: readonly string[] = ["Schema.decodeOption", "Schema.decodeUnknownOption"];

/** @hime5 msch.silent-fallback.flattening-calls */
const FLATTENING: readonly string[] = [
  "Effect.mapError",
  "Effect.try",
  "Effect.tryPromise",
  ...DECODING,
];

/** @hime5 msch.silent-fallback.recovering-calls */
const RECOVERING: readonly string[] = [
  "Effect.catch",
  "Effect.catchCause",
  "Effect.catchTag",
  "Effect.catchTags",
  "Effect.orElseSucceed",
];

/** @hime5 msch.silent-fallback.unwrapping-calls */
const UNWRAPPING: readonly string[] = ["Option.getOrElse"];

/** @hime5 msch.silent-fallback.holding-calls */
const HOLDING: readonly string[] = [...DECODING, "Effect.exit", "Effect.option", "Effect.result"];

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

const answersEmptyIn =
  (calls: readonly string[]) =>
  (node: ESTree.Node): boolean =>
    node.type === "CallExpression" &&
    isNamed(calls)(node.callee) &&
    pipe(
      node.arguments,
      Arr.some((argument) => someNodeIn(argument, answersEmpty)),
    );

const dropsFailure = (node: ESTree.Node): boolean =>
  isNamed(OPTIONAL)(node) || answersEmptyIn(RECOVERING)(node);

const variablesHolding = (
  root: object,
  matches: (node: ESTree.Node) => boolean,
): readonly string[] =>
  pipe(
    nodesAround(root),
    Arr.flatMap((node): readonly string[] => {
      if (
        node.type === "VariableDeclarator" &&
        node.id.type === "Identifier" &&
        Predicate.isNotNull(node.init) &&
        someNodeIn(node.init, matches)
      ) {
        return [node.id.name];
      }
      return [];
    }),
  );

const reaches = (root: object, calls: readonly string[]): boolean => {
  const isCall = isNamed(calls);
  const names = variablesHolding(root, isCall);
  return someNodeIn(
    root,
    (node) => isCall(node) || (node.type === "Identifier" && Arr.contains(names, node.name)),
  );
};

export const mayFallBackSilentlyIn = (root: object): boolean =>
  (someNodeIn(root, dropsFailure) ||
    (someNodeIn(root, answersEmptyIn(UNWRAPPING)) && reaches(root, HOLDING))) &&
  reaches(root, FLATTENING);
