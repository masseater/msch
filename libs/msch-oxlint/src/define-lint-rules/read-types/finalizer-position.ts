import { Array as Arr, Option, Predicate, pipe } from "effect";
import type { Checker, Signature, Type } from "tsrs/sync";
import type { ESTree } from "vite-plus/lint/plugins";

import { argumentIndex, memberOf } from "#/define-lint-rules/recovery-call.ts";
import type { ParserServices } from "#/define-lint-rules/typed-rule.ts";

import { effectChannels, isIntrinsicNamed, returnedType } from "./effect-types.ts";

/** @hime5 msch.finalizer-position.namespaces */
const NAMESPACES = ["Effect", "Scope"] as const;

export const signatureAt = (services: ParserServices, call: ESTree.CallExpression): Signature =>
  services.program.native.checker.getResolvedSignature(services.esTreeNodeToTSNodeMap.get(call));

const mustNotFail =
  (checker: Checker) =>
  (type: Type): boolean =>
    pipe(
      effectChannels(checker)(type),
      Option.exists(
        ({ success, failure }) =>
          isIntrinsicNamed(["never"])(failure) &&
          (success.isTypeParameter() || isIntrinsicNamed(["unknown", "void"])(success)),
      ),
    );

const takesFinalizer = (
  services: ParserServices,
  call: ESTree.CallExpression,
  index: number,
): boolean => {
  const { checker } = services.program.native;
  const signature = signatureAt(services, call);
  const declared = pipe(
    Option.fromNullishOr(signature.getTarget()),
    Option.getOrElse(() => signature),
  );
  const parameter = checker.getParameterType(declared, index);
  return pipe(
    [Option.some(parameter), returnedType(parameter)],
    Arr.getSomes,
    Arr.some(mustNotFail(checker)),
  );
};

const isFinalizer = (services: ParserServices, node: ESTree.Node, parent: ESTree.Node): boolean =>
  parent.type === "CallExpression" &&
  Option.isSome(memberOf(NAMESPACES)(parent.callee)) &&
  pipe(
    argumentIndex(parent, node),
    Option.exists((index) => takesFinalizer(services, parent, index)),
  );

export const isInFinalizer = (services: ParserServices, node: ESTree.Node): boolean => {
  const { parent } = node;
  return (
    Predicate.isNotNullish(parent) &&
    (isFinalizer(services, node, parent) || isInFinalizer(services, parent))
  );
};
