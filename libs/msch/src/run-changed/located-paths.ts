import { isRelativeSpecifier, trimSlashes } from "@r_masseater/quinvaro";
import { Array as Arr, Effect, Match, Option, Predicate, pipe } from "effect";
import { dirname, join, normalize } from "pathe";
import type { ESTree } from "rolldown/utils";

import { scriptOf } from "#/literal-strings.ts";
import { childrenOf, stringsIn } from "#/workspace/index.ts";

import { partOf, withConstant } from "./located-parts.ts";
import type { Scope } from "./located-parts.ts";

/** @hime5 msch.located-paths.importing */
const IMPORTING = [
  "ImportDeclaration",
  "ExportNamedDeclaration",
  "ExportAllDeclaration",
  "ImportExpression",
] as const;

type Importing = Extract<ESTree.Node, { readonly type: (typeof IMPORTING)[number] }>;

const isNode = (value: unknown): value is ESTree.Node =>
  Predicate.isReadonlyObject(value) && Predicate.isString(value["type"]);

/** @hime5 msch.located-paths.importing-types */
const IMPORTING_TYPES: ReadonlySet<string> = new Set(IMPORTING);

const isImporting = (node: ESTree.Node): node is Importing => IMPORTING_TYPES.has(node.type);

const declaredBy = (statement: unknown): readonly ESTree.VariableDeclarator[] => {
  if (!isNode(statement)) {
    return [];
  }
  if (statement.type === "ExportNamedDeclaration") {
    return declaredBy(statement.declaration);
  }
  if (statement.type === "VariableDeclaration") {
    return statement.declarations;
  }
  return [];
};

const scopeWithin = (scope: Scope, node: ESTree.Node): Scope => {
  const declared = pipe(
    childrenOf(node),
    Arr.flatMap((child) => Arr.ensure(child)),
    Arr.flatMap(declaredBy),
  );
  return Arr.reduce(declared, scope, withConstant);
};

const specifiersOf = (node: ESTree.Node): readonly string[] => {
  if (!isImporting(node)) {
    return [];
  }
  return pipe(
    stringsIn(node.source),
    Arr.map(({ text }) => text),
    Arr.filter(isRelativeSpecifier),
  );
};

const exportedIn = ({ declaration }: ESTree.ExportNamedDeclaration): readonly ESTree.Node[] =>
  Match.value(declaration).pipe(
    Match.when({ type: "VariableDeclaration" }, ({ declarations }) =>
      pipe(
        declarations,
        Arr.map(({ id }) => id),
      ),
    ),
    Match.orElse(() => []),
  );

const readWithin =
  (scope: Scope) =>
  (node: ESTree.Node): readonly unknown[] => {
    if (node.type === "VariableDeclarator" && node.init !== null) {
      const { isLocated } = partOf(scope)(node.init);
      return Arr.filter([node.init], () => !isLocated || node.id.type !== "Identifier");
    }
    if (node.type === "MemberExpression" && !node.computed) {
      return [node.object];
    }
    if (node.type === "Property" && !node.computed) {
      return [node.value];
    }
    if (node.type === "ExportNamedDeclaration") {
      return [...exportedIn(node), ...childrenOf(node)];
    }
    return childrenOf(node);
  };

const unknownIn =
  (scope: Scope) =>
  (node: ESTree.Node): readonly unknown[] => {
    if (node.type !== "CallExpression" && node.type !== "NewExpression") {
      return [];
    }
    return pipe(
      node.arguments,
      Arr.filter((argument) => !partOf(scope)(argument).isLocated),
    );
  };

const pathsWithin =
  (outer: Scope) =>
  (value: unknown): readonly string[] => {
    if (!isNode(value)) {
      return pipe(childrenOf(value), Arr.flatMap(pathsWithin(outer)));
    }
    const scope = scopeWithin(outer, value);
    const { isLocated, text } = partOf(scope)(value);
    if (isLocated) {
      return [text, ...pipe(unknownIn(scope)(value), Arr.flatMap(pathsWithin(scope)))];
    }
    const imported = pipe(
      specifiersOf(value),
      Arr.map((specifier) => join(dirname(scope.file), specifier)),
    );
    const inner = pipe(readWithin(scope)(value), Arr.flatMap(pathsWithin(scope)));
    return [...imported, ...inner];
  };

export const locatedPathsIn = (file: string, source: string): Effect.Effect<readonly string[]> =>
  scriptOf(file, source).pipe(
    Effect.map(
      Option.match({
        onNone: (): readonly string[] => [],
        onSome: ({ program }) =>
          pipe(
            pathsWithin({ file, constants: {} })(program),
            Arr.map((path) => trimSlashes({ trailing: true })(normalize(path))),
            Arr.dedupe,
          ),
      }),
    ),
  );
