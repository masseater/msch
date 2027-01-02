import { mergeDistinct, mergeValue, sectionOf } from "@r_masseater/msch-workspace/merge-value";
import { Array as Arr, Option, Predicate, Record as Rec, pipe } from "effect";
import type { UserConfig } from "vite-plus";

import type { Section } from "#/config-weakenings/index.ts";

/** @hime5 msch.given-config.linter-keys */
const LINTER_KEYS: readonly string[] = ["y8", "fu4", "wism", "h56m", "hime5"];

/**
 * @hime5 msch.given-config.source-keys
 * @internal
 */
export const SOURCE_KEYS = [
  "dependencies",
  "skills",
] as const satisfies readonly (keyof UserConfig)[];

/** @hime5 msch.given-config.extends */
const EXTENDS = "extends";

const layered = (base: unknown, own: unknown): Section => {
  const given = sectionOf(own);
  return { ...given, [EXTENDS]: mergeValue([base], given[EXTENDS] ?? []) };
};

const mergedKey =
  (base: Section) =>
  (own: unknown, key: string): unknown => {
    if (!Rec.has(base, key)) {
      return own;
    }
    if (Arr.contains(LINTER_KEYS, key)) {
      return layered(base[key], own);
    }
    if (Arr.contains<string>(SOURCE_KEYS, key)) {
      return mergeDistinct(base[key], own);
    }
    return mergeValue(base[key], own);
  };

const builtKey = (value: unknown, key: string): unknown => {
  if (Arr.contains(LINTER_KEYS, key)) {
    return { [EXTENDS]: [value] };
  }
  return value;
};

/** @internal */
export const mergeConfig = (base: UserConfig, given: UserConfig): UserConfig => {
  const built = sectionOf(base);
  const merged: unknown = {
    ...pipe(built, Rec.map(builtKey)),
    ...pipe(sectionOf(given), Rec.map(mergedKey(built))),
  };
  return pipe(
    Option.liftPredicate(merged, (value): value is UserConfig => Predicate.isObject(value)),
    Option.getOrElse(() => base),
  );
};
