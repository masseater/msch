import { createRequire } from "node:module";

import type { ToolSections } from "@r_masseater/vite-plus-adopt";
import { Option, Predicate, pipe } from "effect";

/** Module shape textlint expects for a filter rule in the preset's filterModules setting. */
type Filter = NonNullable<NonNullable<ToolSections["textlint"]>["filterModules"]>[string];

/** Tells whether a loaded module value can serve as a textlint filter, which is a function. */
const isFilter = (value: unknown): value is Filter => Predicate.isFunction(value);

/**
 * Takes the filter from a loaded package, failing with the package name when it does not export
 * one.
 */
const filterIn = (specifier: string, loaded: unknown): Filter =>
  pipe(
    Option.liftPredicate(loaded, isFilter),
    Option.getOrThrowWith(() => new TypeError(`${specifier} does not export a textlint filter`)),
  );

/**
 * Unwraps the default export of a CommonJS module loaded through require, or keeps the value when
 * it has none.
 */
const defaultOf = (loaded: unknown): unknown =>
  pipe(
    Option.liftPredicate(loaded, Predicate.hasProperty("default")),
    Option.map((module) => module.default),
    Option.getOrElse(() => loaded),
  );

/**
 * Filter rules the lint preset hands to textlint, loaded once from their packages so comments, node
 * types and allowlisted words can silence findings.
 * @hime5 msch.textlint-filters.filter-modules
 */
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
