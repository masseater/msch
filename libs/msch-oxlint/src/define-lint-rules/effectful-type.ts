import { Array as Arr, Option, pipe } from "effect";
import type { Checker, Type } from "tsrs/sync";

import { isIntrinsicNamed, membersOf, propertyType, returnedType } from "./effect-types.ts";

/** @hime5 msch.effectful-type.type-ids */
const TYPE_IDS = ["~effect/Effect", "~effect/Stream", "~effect/Layer"] as const;

const isLazy =
  (checker: Checker) =>
  (type: Type): boolean =>
    pipe(
      TYPE_IDS,
      Arr.some((id) => Option.isSome(propertyType(checker, id)(type))),
    );

export const isEffectful =
  (checker: Checker) =>
  (type: Type): boolean =>
    pipe(membersOf(type), Arr.every(isLazy(checker)));

export const givesEffect =
  (checker: Checker) =>
  (type: Type): boolean =>
    isEffectful(checker)(type) || Option.exists(returnedType(type), isEffectful(checker));

export const isPromise =
  (checker: Checker) =>
  (type: Type): boolean =>
    pipe(
      propertyType(checker, "then")(type),
      Option.exists((then) => Arr.isReadonlyArrayNonEmpty(then.getCallSignatures())),
    );

export const isEmpty = isIntrinsicNamed(["undefined", "void"]);

export const isNullish = isIntrinsicNamed(["null", "undefined", "void"]);
