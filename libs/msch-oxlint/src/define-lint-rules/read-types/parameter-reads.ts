import { Array as Arr, Option, pipe } from "effect";
import type { Node } from "tsrs/ast";
import {
  isAsExpression,
  isCallExpression,
  isElementAccessExpression,
  isObjectBindingPattern,
  isPropertyAccessExpression,
  isStringLiteral,
  isVariableDeclaration,
} from "tsrs/ast/is";
import type { Project, Signature, Symbol as TypeSymbol } from "tsrs/sync";

import { originOf } from "./declared-outside.ts";

const readsNamedField = (reference: Node): boolean => {
  const { parent } = reference;
  if (isPropertyAccessExpression(parent)) {
    return parent.expression === reference;
  }
  if (isElementAccessExpression(parent)) {
    return parent.expression === reference && isStringLiteral(parent.argumentExpression);
  }
  if (isVariableDeclaration(parent)) {
    return isObjectBindingPattern(parent.name);
  }
  if (isCallExpression(parent)) {
    return pipe(parent.arguments, Arr.some(isStringLiteral));
  }
  return isAsExpression(parent);
};

const isReadByName =
  (project: Project) =>
  (parameter: TypeSymbol): boolean =>
    pipe(
      Option.fromNullishOr(parameter.valueDeclaration),
      Option.exists(({ path }) =>
        pipe(
          project.checker.getReferencesToSymbolInFile(path, parameter),
          Arr.map((handle) => Option.fromNullishOr(handle.resolve(project))),
          Arr.getSomes,
          Arr.some(readsNamedField),
        ),
      ),
    );

export const readsByName =
  (project: Project, signature: Signature) =>
  (index: number): boolean =>
    pipe(
      Arr.get(signature.getParameters(), index),
      Option.filter((parameter) => originOf(project)(parameter) === "own"),
      Option.exists(isReadByName(project)),
    );
