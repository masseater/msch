import { Array as Arr, Effect, Option, Predicate, String as Str, pipe } from "effect";
import { parse } from "vite-plus";

import { childrenOf, propertyValue, stringsIn } from "#/shared/workspace/index.ts";
import type { FoundString } from "#/shared/workspace/index.ts";

import type { PathMention } from "./path-mention.ts";

/**
 * Shift that undoes the opening parenthesis wrapped around the tsconfig source to parse it as an
 * expression, so positions match the original file.
 * @hime5 msch.tsconfig-paths.wrap-offset
 */
const WRAP_OFFSET = 1;

/**
 * Characters that start a glob in an include pattern, where the fixed directory part ends.
 * @hime5 msch.tsconfig-paths.wildcard
 */
const WILDCARD = /[*?[{]/u;

/**
 * Path segment delimiter used to cut an include pattern into directories.
 * @hime5 msch.tsconfig-paths.separator
 */
const SEPARATOR = "/";

/**
 * Prefix that marks an extends value as a relative file rather than a package name.
 * @hime5 msch.tsconfig-paths.relative-prefix
 */
const RELATIVE = ".";

/**
 * Suffix TypeScript adds when an extends path omits it, so both spellings are checked.
 * @hime5 msch.tsconfig-paths.json-extension
 */
const JSON_EXTENSION = ".json";

/** Tells whether a parsed syntax node is an object literal. */
const isObject = (node: unknown): boolean =>
  Predicate.isReadonlyObject(node) && node["type"] === "ObjectExpression";

/** Finds the outermost object literal in the parsed tsconfig, which holds its settings. */
const firstObject = (node: unknown): Option.Option<unknown> => {
  if (isObject(node)) {
    return Option.some(node);
  }
  return pipe(childrenOf(node), Arr.findFirst(firstObject));
};

/** Keeps the directories of an include pattern before its first glob segment. */
const leadingDirectory = (pattern: string): string =>
  pipe(
    Str.split(pattern, SEPARATOR),
    Arr.takeWhile((segment) => !WILDCARD.test(segment)),
    Arr.join(SEPARATOR),
  );

/**
 * Collects the path mentions of one tsconfig field, with their candidate files and positions,
 * skipping values that point nowhere.
 */
const listed =
  (root: unknown) =>
  (
    name: string,
    candidatesOf: (text: string) => readonly string[],
    valuesOf: (value: unknown) => readonly FoundString[] = stringsIn,
  ): readonly PathMention[] =>
    pipe(
      propertyValue(name)(root),
      Option.toArray,
      Arr.flatMap(valuesOf),
      Arr.map(({ text, start }: FoundString): PathMention => ({
        field: name,
        text,
        candidates: candidatesOf(text),
        index: start - WRAP_OFFSET,
      })),
      Arr.filter(({ candidates }) => Arr.isReadonlyArrayNonEmpty(candidates)),
    );

/** Gathers every object literal nested anywhere under a syntax node. */
const objectsIn = (node: unknown): readonly unknown[] => [
  ...Arr.filter([node], isObject),
  ...pipe(childrenOf(node), Arr.flatMap(objectsIn)),
];

/** Reads the path strings of the project references entries. */
const referencedPaths = (references: unknown): readonly FoundString[] =>
  pipe(
    objectsIn(references),
    Arr.flatMap((reference) => Option.toArray(propertyValue("path")(reference))),
    Arr.flatMap(stringsIn),
  );

/** Treats a mentioned path as naming exactly one file or directory. */
const exactly = (text: string): readonly string[] => [text];

/**
 * Gives the files an extends value may name when it is relative, with and without the json suffix;
 * package names yield none.
 */
const relativeConfig = (text: string): readonly string[] => {
  if (Str.startsWith(RELATIVE)(text)) {
    return [text, `${text}${JSON_EXTENSION}`];
  }
  return [];
};

/** Gives the fixed directory at the head of an include pattern, if the pattern has one. */
const patternRoot = (text: string): readonly string[] =>
  pipe([leadingDirectory(text)], Arr.filter(Str.isNonEmpty));

/**
 * Finds the paths a tsconfig names in references, extends, files and include, so the layout check
 * can verify they exist.
 * @internal
 */
export const tsconfigMentions = Effect.fn("tsconfigMentions")(function* tsconfigMentions(
  file: string,
  source: string,
) {
  const parsed = yield* Effect.promise(() => parse(`${file}.ts`, `(${source})`, { lang: "ts" }));
  const program: unknown = parsed.program;
  const root = firstObject(program);
  return pipe(
    root,
    Option.toArray,
    Arr.flatMap((object) =>
      Arr.flatten([
        listed(object)("references", exactly, referencedPaths),
        listed(object)("extends", relativeConfig),
        listed(object)("files", exactly),
        listed(object)("include", patternRoot),
      ]),
    ),
  );
});
