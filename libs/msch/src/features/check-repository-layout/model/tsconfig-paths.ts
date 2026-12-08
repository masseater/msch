import { Array as Arr, Effect, Option, Predicate, String as Str, pipe } from "effect";
import { parse } from "vite-plus";

import { childrenOf, propertyValue, stringsIn } from "#/shared/workspace/index.ts";
import type { FoundString } from "#/shared/workspace/index.ts";

import type { PathMention } from "./path-mention.ts";

/** @hime5 msch.tsconfig-paths.wrap-offset Shift that undoes the opening parenthesis wrapped around the tsconfig source to parse it as an expression, so positions match the original file. */
const WRAP_OFFSET = 1;

/** @hime5 msch.tsconfig-paths.wildcard Characters that start a glob in an include pattern, where the fixed directory part ends. */
const WILDCARD = /[*?[{]/u;

/** @hime5 msch.tsconfig-paths.separator Path segment delimiter used to cut an include pattern into directories. */
const SEPARATOR = "/";

/** @hime5 msch.tsconfig-paths.relative-prefix Prefix that marks an extends value as a relative file rather than a package name. */
const RELATIVE = ".";

/** @hime5 msch.tsconfig-paths.json-extension Suffix TypeScript adds when an extends path omits it, so both spellings are checked. */
const JSON_EXTENSION = ".json";

const isObject = (node: unknown): boolean =>
  Predicate.isReadonlyObject(node) && node["type"] === "ObjectExpression";

const firstObject = (node: unknown): Option.Option<unknown> => {
  if (isObject(node)) {
    return Option.some(node);
  }
  return pipe(childrenOf(node), Arr.findFirst(firstObject));
};

const leadingDirectory = (pattern: string): string =>
  pipe(
    Str.split(pattern, SEPARATOR),
    Arr.takeWhile((segment) => !WILDCARD.test(segment)),
    Arr.join(SEPARATOR),
  );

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

const objectsIn = (node: unknown): readonly unknown[] => [
  ...Arr.filter([node], isObject),
  ...pipe(childrenOf(node), Arr.flatMap(objectsIn)),
];

const referencedPaths = (references: unknown): readonly FoundString[] =>
  pipe(
    objectsIn(references),
    Arr.flatMap((reference) => Option.toArray(propertyValue("path")(reference))),
    Arr.flatMap(stringsIn),
  );

const exactly = (text: string): readonly string[] => [text];

const relativeConfig = (text: string): readonly string[] => {
  if (Str.startsWith(RELATIVE)(text)) {
    return [text, `${text}${JSON_EXTENSION}`];
  }
  return [];
};

const patternRoot = (text: string): readonly string[] =>
  pipe([leadingDirectory(text)], Arr.filter(Str.isNonEmpty));

/** @internal */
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
