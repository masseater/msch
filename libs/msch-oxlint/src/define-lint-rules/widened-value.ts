import { Array as Arr, Option, pipe } from "effect";
import { isExpression, isTypeNode } from "tsrs/ast/is";
import type { Project, Type } from "tsrs/sync";
import type { ESTree } from "vite-plus/lint/plugins";

import { membersOf, returnedType } from "./effect-types.ts";
import { erasedForm, losesType, successOf } from "./type-erasure.ts";
import type { ParserServices } from "./typed-rule.ts";

/** @hime5 msch.widened-value.annotated-function */
export type AnnotatedFunction = ESTree.ArrowFunctionExpression | ESTree.Function;

export const typeAt = (services: ParserServices, node: ESTree.Node): Type =>
  services.getTypeAtLocation(node).native;

export const writtenType = (services: ParserServices, node: ESTree.TSType): Option.Option<Type> =>
  pipe(
    Option.liftPredicate(services.esTreeNodeToTSNodeMap.get(node), isTypeNode),
    Option.map((found) => services.program.native.checker.getTypeFromTypeNode(found)),
  );

const successesIn = (project: Project, known: readonly Type[]): readonly Type[] =>
  pipe(known, Arr.flatMap(membersOf), Arr.map(successOf(project)), Arr.getSomes);

export const isWidened = (
  services: ParserServices,
  written: Type,
  known: readonly Type[],
): boolean => {
  const project = services.program.native;
  const form = erasedForm(project)(written);
  if (Option.isSome(form)) {
    return losesType(project, form.value)(known);
  }
  return pipe(
    successOf(project)(written),
    Option.exists((success) => isWidened(services, success, successesIn(project, known))),
  );
};

const erases = (services: ParserServices, type: Type): boolean =>
  Option.isSome(erasedForm(services.program.native)(type)) ||
  pipe(
    successOf(services.program.native)(type),
    Option.exists((success) => erases(services, success)),
  );

export const isDemanded = (services: ParserServices, node: AnnotatedFunction): boolean =>
  pipe(
    Option.liftPredicate(services.esTreeNodeToTSNodeMap.get(node), isExpression),
    Option.flatMap((found) =>
      Option.fromNullishOr(services.program.native.checker.getContextualType(found)),
    ),
    Option.flatMap(returnedType),
    Option.exists((returned) => erases(services, returned)),
  );

export const isErasing = (services: ParserServices, annotation: ESTree.TSType): boolean =>
  pipe(
    writtenType(services, annotation),
    Option.exists((type) => erases(services, type)),
  );
