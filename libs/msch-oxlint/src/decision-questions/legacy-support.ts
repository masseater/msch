import { Array as Arr, Option, String as Str, pipe } from "effect";
import type { ESTree } from "vite-plus/lint/plugins";

import { someNodeIn } from "./node-search.ts";

/** @hime5 msch.legacy-support.words */
const WORDS: readonly string[] = [
  "backcompat",
  "deprecated",
  "former",
  "legacy",
  "migrate",
  "migrated",
  "migration",
  "obsolete",
  "old",
  "outdated",
  "retired",
];

const wordsIn = (name: string): readonly string[] =>
  pipe(Str.snakeCase(name), Str.toLowerCase, Str.split("_"));

const isNamedOld = (node: ESTree.Node): boolean =>
  node.type === "Identifier" &&
  pipe(
    wordsIn(node.name),
    Arr.some((word) => Arr.contains(WORDS, word)),
  );

const ownerOf = (node: ESTree.Node): Option.Option<string> => {
  if (node.type === "MemberExpression" && node.object.type === "Identifier") {
    return Option.some(node.object.name);
  }
  return Option.none();
};

const readsAnotherName = (node: ESTree.Node): boolean =>
  node.type === "LogicalExpression" &&
  node.operator !== "&&" &&
  pipe(
    Option.all({ first: ownerOf(node.left), second: ownerOf(node.right) }),
    Option.exists(({ first, second }) => first === second),
  );

const readsOldForm = (node: ESTree.Node): boolean => isNamedOld(node) || readsAnotherName(node);

const isImport = (root: object): boolean => "type" in root && root.type === "ImportDeclaration";

export const maySupportLegacyIn = (root: object): boolean =>
  !isImport(root) && someNodeIn(root, readsOldForm);
