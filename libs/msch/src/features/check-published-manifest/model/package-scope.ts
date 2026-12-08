import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Option, Order, Record as Rec, String as Str, pipe } from "effect";

import { scopeOfName } from "#/shared/lib/registries.ts";
import { problemAtIndex } from "#/shared/lib/text-position.ts";
import type { PublishedFile } from "#/shared/package/index.ts";

/** @hime5 msch.package-scope.rule Rule that keeps every published package of a repository under one npm scope. */
const RULE: RuleName = "package-scope";

/** @hime5 msch.package-scope.name-key Manifest key a scope finding points at. */
const NAME_KEY = '"name"';

/** @hime5 msch.package-scope.start Offset used when the manifest has no name key. */
const START = 0;

const unscopedName =
  (scope: string) =>
  ({ manifest }: PublishedFile): Option.Option<string> =>
    pipe(
      Option.fromUndefinedOr(manifest.name),
      Option.filter((name) => !Str.startsWith(scope)(name)),
    );

const nameIndex = (source: string): number =>
  pipe(
    Str.indexOf(NAME_KEY)(source),
    Option.getOrElse(() => START),
  );

const BY_COUNT = Order.mapInput(
  Order.Number,
  ([, names]: readonly [string, readonly string[]]) => names.length,
);

/** @internal */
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

const messageFor = (scope: string, name: string): string =>
  `Most packages of this repository are published under the ${scope} scope, and one scope tells whose packages they are. Rename "${name}" to "${scope}${Str.replace(/^@[^/]+\//u, "")(name)}".`;

/** @internal */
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
