import { Array as Arr, Option, pipe } from "effect";
import type { Checker, Type } from "tsrs/sync";

import {
  membersOf,
  propertyType,
  returnedType,
} from "#/define-lint-rules/read-types/effect-types.ts";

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
