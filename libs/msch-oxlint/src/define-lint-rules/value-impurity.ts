import { Array as Arr, Option, String as Str, pipe } from "effect";
import type { Type } from "tsrs/sync";
import type { Context } from "vite-plus/lint/plugins";

import { nameOf, nodeOf } from "./autofix.ts";
import type { Impurity } from "./body-impurity.ts";
import type { NamedFunction } from "./body-nodes.ts";
import { isIntrinsicNamed, membersOf, returnedType } from "./effect-types.ts";
import { isEmpty, isNullish, isPromise } from "./effectful-type.ts";
import type { ParserServices } from "./typed-rule.ts";

/** @hime5 msch.value-impurity.component-file */
const COMPONENT_FILE = ".tsx";

const isComponent = ({ filename }: Context, name: string): boolean =>
  Str.endsWith(COMPONENT_FILE)(filename) && Str.capitalize(name) === name;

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
  if (pipe(members, Arr.some(isPromise(services.program.native.checker)))) {
    return pipe(
      Option.some("promise" as const),
      Option.filter(() => node.async || !isComponent(context, name)),
    );
  }
  if (Arr.isReadonlyArrayNonEmpty(members) && pipe(members, Arr.every(isEmpty))) {
    return Option.some("noValue");
  }
  if (pipe(members, Arr.some(isNullish)) && !isComponent(context, name)) {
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
