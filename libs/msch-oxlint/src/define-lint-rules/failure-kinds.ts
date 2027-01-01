import { Array as Arr, Option, Predicate, pipe } from "effect";
import type { Checker, Type } from "tsrs/sync";

import { isIntrinsicNamed, membersOf, propertyType } from "./effect-types.ts";

/** @hime5 msch.failure-kinds.undecided-types */
const UNDECIDED = ["any", "unknown"] as const;

const isUndecided = (type: Type): boolean =>
  isIntrinsicNamed(UNDECIDED)(type) || type.isTypeParameter() || type.isConditionalType();

const isErrorObject =
  (checker: Checker) =>
  (type: Type): boolean =>
    type.isObjectType() &&
    pipe(
      ["message", "name"],
      Arr.every((name) => Option.isSome(propertyType(checker, name)(type))),
    );

const membersUnder =
  (checker: Checker, name: string) =>
  (type: Type): readonly Type[] =>
    pipe(
      propertyType(checker, name)(type),
      Option.map(membersOf),
      Option.getOrElse((): readonly Type[] => []),
    );

const tagsOf =
  (checker: Checker) =>
  (type: Type): readonly string[] =>
    pipe(
      membersUnder(checker, "_tag")(type),
      Arr.flatMap((tag): readonly string[] => {
        if (tag.isLiteralType() && Predicate.isString(tag.value)) {
          return [tag.value];
        }
        return [];
      }),
    );

const kindsOfMember =
  (checker: Checker) =>
  (type: Type): readonly string[] => {
    const reasons = pipe(membersUnder(checker, "reason")(type), Arr.flatMap(tagsOf(checker)));
    if (Arr.isReadonlyArrayNonEmpty(reasons)) {
      return reasons;
    }
    const tags = tagsOf(checker)(type);
    if (Arr.isReadonlyArrayNonEmpty(tags)) {
      return tags;
    }
    return [checker.typeToString(type)];
  };

export const failuresIn =
  (checker: Checker) =>
  (failure: Type): readonly Type[] => {
    const members = membersOf(failure);
    if (pipe(members, Arr.some(isUndecided))) {
      return [];
    }
    return pipe(members, Arr.filter(isErrorObject(checker)));
  };

export const isTagged =
  (checker: Checker, tag: string) =>
  (failure: Type): boolean =>
    Arr.contains(tagsOf(checker)(failure), tag);

export const failureKinds =
  (checker: Checker) =>
  (failures: readonly Type[]): readonly string[] =>
    pipe(failures, Arr.flatMap(kindsOfMember(checker)), Arr.dedupe);
