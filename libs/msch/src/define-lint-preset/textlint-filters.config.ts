import { createRequire } from "node:module";

import type { ToolSections } from "@r_masseater/vite-plus-adopt";
import { Option, Predicate, pipe } from "effect";

/** @hime5 msch.textlint-filters.filter */
type Filter = NonNullable<NonNullable<ToolSections["textlint"]>["filterModules"]>[string];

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
export const textlintFilters: NonNullable<NonNullable<ToolSections["textlint"]>["filterModules"]> =
  {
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
