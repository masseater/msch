import { Array as Arr, Option, pipe } from "effect";
import type { Checker, Type } from "tsrs/sync";

import { isIntrinsicNamed, propertyType } from "#/define-lint-rules/read-types/effect-types.ts";

export const isPromise =
  (checker: Checker) =>
  (type: Type): boolean =>
    pipe(
      propertyType(checker, "then")(type),
      Option.exists((then) => Arr.isReadonlyArrayNonEmpty(then.getCallSignatures())),
    );

export const isEmpty = isIntrinsicNamed(["undefined", "void"]);

export const isNullish = isIntrinsicNamed(["null", "undefined", "void"]);
