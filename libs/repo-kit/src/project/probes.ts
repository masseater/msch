import { Array as Arr, pipe } from "effect";

import type { Checker, Type } from "#/compiler.ts";
import { SCHEMA_TYPE_PROPERTIES } from "#/values.ts";

import { prefetchOf } from "./memo-checker.ts";

const alone = (value: unknown): readonly unknown[] => [value];

/** @internal */
export const eachAlone = (values: readonly unknown[]): readonly (readonly unknown[])[] =>
  pipe(values, Arr.map(alone));

/** @internal */
export const schemaProbesAhead =
  (checker: Checker) =>
  (types: readonly Type[]): void => {
    prefetchOf(checker).ahead(
      "getPropertyOfType",
      pipe(
        types,
        Arr.flatMap((type) =>
          pipe(
            SCHEMA_TYPE_PROPERTIES,
            Arr.map((name): readonly unknown[] => [type, name]),
          ),
        ),
      ),
    );
  };

export const valueProbesAhead =
  (checker: Checker) =>
  (types: readonly Type[]): void => {
    const { ahead, unionMembers } = prefetchOf(checker);
    ahead("isArrayLikeType", eachAlone(types));
    unionMembers(types);
    schemaProbesAhead(checker)(types);
  };
