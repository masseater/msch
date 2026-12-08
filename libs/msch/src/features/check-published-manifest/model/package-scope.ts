import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Option, Order, Record as Rec, String as Str, pipe } from "effect";

import { scopeOfName } from "#/shared/lib/registries.ts";
import { problemAtIndex } from "#/shared/lib/text-position.ts";
import type { PublishedFile } from "#/shared/package/index.ts";

/**
 * Rule that keeps every published package of a repository under one npm scope.
 * @hime5 msch.package-scope.rule
 */
const RULE: RuleName = "package-scope";

/**
 * Manifest key a scope finding points at.
 * @hime5 msch.package-scope.name-key
 */
const NAME_KEY = '"name"';

/**
 * Offset used when the manifest has no name key.
 * @hime5 msch.package-scope.start
 */
const START = 0;

/** Finds the name of a published package that lies outside the repository's scope. */
const unscopedName =
  (scope: string) =>
  ({ manifest }: PublishedFile): Option.Option<string> =>
    pipe(
      Option.fromUndefinedOr(manifest.name),
      Option.filter((name) => !Str.startsWith(scope)(name)),
    );

/** Finds where the name is written in a manifest. */
const nameIndex = (source: string): number =>
  pipe(
    Str.indexOf(NAME_KEY)(source),
    Option.getOrElse(() => START),
  );

/** Orders scopes by how many packages use them. */
const BY_COUNT = Order.mapInput(
  Order.Number,
  ([, names]: readonly [string, readonly string[]]) => names.length,
);

/**
 * Finds the scope most published packages use, which the rest should follow.
 * @internal
 */
export const sharedScope = (names: readonly string[]): Option.Option<string> =>
  pipe(
    names,
    Arr.flatMap((name) => Option.toArray(scopeOfName(name))),
    Arr.groupBy((scope) => scope),
    Rec.toEntries,
    Arr.sortBy(Order.mapInput(Order.String, ([scope]: readonly [string, unknown]) => scope)),
    Arr.match({
      onEmpty: () => Option.none<string>(),
      onNonEmpty: (groups) => Option.some(Arr.max(BY_COUNT)(groups)[START]),
    }),
  );

/** Explains why a package should move into the shared scope and what to rename it to. */
const messageFor = (scope: string, name: string): string =>
  `Most packages of this repository are published under the ${scope} scope, and one scope tells whose packages they are. Rename "${name}" to "${scope}${Str.replace(/^@[^/]+\//u, "")(name)}".`;

/**
 * Reports a published package that lies outside the repository's scope.
 * @internal
 */
export const scopeProblems =
  (scope: string) =>
  (found: PublishedFile): readonly Problem[] =>
    pipe(
      unscopedName(scope)(found),
      Option.map((name) =>
        problemAtIndex(RULE)(found.entry.file, found.source)(
          nameIndex(found.source),
          messageFor(scope, name),
        ),
      ),
      Option.toArray,
    );
