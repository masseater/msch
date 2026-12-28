import { createRequire } from "node:module";

import { Option, Predicate, pipe } from "effect";
import type { UserConfig } from "vite-plus";

type Filter = NonNullable<NonNullable<UserConfig["textlint"]>["filterModules"]>[string];

const isFilter = (value: unknown): value is Filter => Predicate.isFunction(value);

const filterIn = (specifier: string, loaded: unknown): Filter =>
  pipe(
    Option.liftPredicate(loaded, isFilter),
    Option.getOrThrowWith(() => new TypeError(`${specifier} does not export a textlint filter`)),
  );

const defaultOf = (loaded: unknown): unknown =>
  pipe(
    Option.liftPredicate(loaded, Predicate.hasProperty("default")),
    Option.map((module) => module.default),
    Option.getOrElse(() => loaded),
  );

/** @hime5 msch.textlint-filters.filter-modules */
export const textlintFilters: NonNullable<NonNullable<UserConfig["textlint"]>["filterModules"]> = {
  comments: filterIn(
    "textlint-filter-rule-comments",
    createRequire(import.meta.url)("textlint-filter-rule-comments"),
  ),
  "node-types": filterIn(
    "textlint-filter-rule-node-types",
    createRequire(import.meta.url)("textlint-filter-rule-node-types"),
  ),
  allowlist: filterIn(
    "textlint-filter-rule-allowlist",
    defaultOf(createRequire(import.meta.url)("textlint-filter-rule-allowlist")),
  ),
};
