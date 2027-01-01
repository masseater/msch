import { scriptOf } from "@r_masseater/msch-checks/literal-strings";
import { childrenOf, stringsIn } from "@r_masseater/msch-workspace/workspace";
import { isRelativeSpecifier, trimSlashes } from "@r_masseater/quinvaro";
import { Array as Arr, Effect, Match, Option, Predicate, pipe } from "effect";
import { dirname, join, normalize } from "pathe";
import type { ESTree } from "rolldown/utils";

import { isLocatedPart, partOf, withConstant } from "./located-parts.ts";
import type { Scope } from "./located-parts.ts";

type Importing = Extract<
  ESTree.Node,
  {
    readonly type:
      | "ImportDeclaration"
      | "ExportNamedDeclaration"
      | "ExportAllDeclaration"
      | "ImportExpression";
  }
>;

const isNode = Predicate.compose(Predicate.hasProperty("type"), (value): value is ESTree.Node =>
  Predicate.isString(value.type),
);

/** @hime5 msch.located-paths.importing-set */
const IMPORTING_TYPES: ReadonlySet<string> = new Set<Importing["type"]>([
  "ImportDeclaration",
  "ExportNamedDeclaration",
  "ExportAllDeclaration",
  "ImportExpression",
]);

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
      const located = isLocatedPart(partOf(scope)(node.init));
      return Arr.filter([node.init], () => !located || node.id.type !== "Identifier");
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
      Arr.filter((argument) => !isLocatedPart(partOf(scope)(argument))),
    );
  };

const pathsWithin =
  (outer: Scope) =>
  (value: unknown): readonly string[] => {
    if (!isNode(value)) {
      return pipe(childrenOf(value), Arr.flatMap(pathsWithin(outer)));
    }
    const scope = scopeWithin(outer, value);
    const part = partOf(scope)(value);
    if (isLocatedPart(part)) {
      return [part.text, ...pipe(unknownIn(scope)(value), Arr.flatMap(pathsWithin(scope)))];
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
