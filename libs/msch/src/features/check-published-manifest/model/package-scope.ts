import { Option, String as Str, pipe } from "effect";

import type { PublishedFile } from "#/entities/package/index.ts";
import type { Problem, RuleName } from "#/shared/lib/problem.ts";
import { problemAtIndex } from "#/shared/lib/text-position.ts";

const RULE: RuleName = "package-scope";
const NAME_KEY = '"name"';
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

const messageFor = (scope: string, name: string): string =>
  `Packages are published only under the ${scope} scope. Rename "${name}" to "${scope}${Str.replace(/^@[^/]+\//u, "")(name)}".`;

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
