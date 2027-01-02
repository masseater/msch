import { Array as Arr, Option, String as Str, pipe } from "effect";
import type { Type } from "tsrs/sync";
import type { Context } from "vite-plus/lint/plugins";

import { nameOf, nodeOf } from "#/define-lint-rules/autofix.ts";
import type { NamedFunction } from "#/define-lint-rules/body-nodes.ts";
import {
  isIntrinsicNamed,
  membersOf,
  propertyType,
  returnedType,
} from "#/define-lint-rules/read-types/effect-types.ts";
import type { ParserServices } from "#/define-lint-rules/typed-rule.ts";

import type { Impurity } from "./body-impurity.ts";
import { isEmpty, isNullish, isPromise } from "./empty-type.ts";

/** @hime5 msch.value-impurity.component-file */
const COMPONENT_FILE = ".tsx";

/** @hime5 msch.value-impurity.view-builder */
const VIEW_BUILDER = "~effect/ui/View/BuilderMsg";

const isView =
  ({ program }: ParserServices) =>
  (type: Type): boolean =>
    Option.isSome(propertyType(program.native.checker, VIEW_BUILDER)(type));

export const valueFinding = (
  context: Context,
  services: ParserServices,
  { name, node }: NamedFunction,
): Option.Option<Impurity> => {
  const members = pipe(
    returnedType(services.getTypeAtLocation(node).native),
    Option.map(membersOf),
    Option.getOrElse((): readonly Type[] => []),
  );
  const isComponent =
    Str.capitalize(name) === name &&
    (Str.endsWith(COMPONENT_FILE)(context.filename) || pipe(members, Arr.some(isView(services))));
  if (pipe(members, Arr.some(isPromise(services.program.native.checker)))) {
    return pipe(
      Option.some("promise" as const),
      Option.filter(() => node.async || !isComponent),
    );
  }
  if (Arr.isReadonlyArrayNonEmpty(members) && pipe(members, Arr.every(isEmpty))) {
    return Option.some("noValue");
  }
  if (pipe(members, Arr.some(isNullish)) && !isComponent) {
    return Option.some("nullable");
  }
  return Option.none();
};

export const guardsUnknown = (services: ParserServices, { node }: NamedFunction): boolean => {
  const guarded = pipe(
    Option.fromNullishOr(node.returnType),
    Option.flatMap(({ typeAnnotation }) => nodeOf("TSTypePredicate")(typeAnnotation)),
    Option.flatMap(({ parameterName }) => nameOf(parameterName)),
  );
  return pipe(
    node.params,
    Arr.some(
      (parameter) =>
        pipe(
          nameOf(parameter),
          Option.exists((name) => Option.contains(guarded, name)),
        ) && isIntrinsicNamed(["unknown"])(services.getTypeAtLocation(parameter).native),
    ),
  );
};
