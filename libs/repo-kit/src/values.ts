import { Array as Arr, Option, pipe } from "effect";

import type { Checker, Type } from "./compiler.ts";

/** @hime5 repo-kit.values.value */
export type Value = string | number;

/** @hime5 repo-kit.values.vocabulary */
export interface Vocabulary {
  readonly values: readonly Value[];
  readonly admitsUnnamedValues: boolean;
}

/** @hime5 repo-kit.values.schema-type-properties */
export const SCHEMA_TYPE_PROPERTIES = ["Type", "_output"] as const;

/** @hime5 repo-kit.values.minimum-set-size */
const MINIMUM_SET_SIZE = 2;

const literalValueOf = (type: Type): Option.Option<Value> => {
  if (type.isStringLiteralType() || type.isNumberLiteralType()) {
    return Option.some(type.value);
  }
  return Option.none();
};

export const schemaTypeOf =
  (checker: Checker) =>
  (type: Type): Option.Option<Type> =>
    Arr.findFirst(SCHEMA_TYPE_PROPERTIES, (name) =>
      Option.fromUndefinedOr(checker.getPropertyOfType(type, name)),
    ).pipe(Option.map((property) => checker.getTypeOfSymbol(property)));

export const vocabularyOf =
  (checker: Checker) =>
  (type: Type): Option.Option<Vocabulary> => {
    if (!type.isUnionType()) {
      return Option.none();
    }
    const optionalIds = new Set([checker.getUndefinedType().id, checker.getNullType().id]);
    const members = pipe(
      type.getTypes(),
      Arr.filter((member) => !optionalIds.has(member.id)),
    );
    const values = Arr.getSomes(
      pipe(
        members,
        Arr.map((member) => literalValueOf(member)),
      ),
    );
    if (values.length < MINIMUM_SET_SIZE) {
      return Option.none();
    }
    return Option.some({ values, admitsUnnamedValues: values.length !== members.length });
  };
