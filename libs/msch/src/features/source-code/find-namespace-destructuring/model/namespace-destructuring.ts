import {
  SyntaxKind,
  isIdentifier,
  isImportDeclaration,
  isStringLiteral,
  isVariableDeclaration,
} from "@r_masseater/repo-kit/compiler";
import type { Node, SourceFile, VariableDeclaration } from "@r_masseater/repo-kit/compiler";
import { problemAt } from "@r_masseater/repo-kit/problem";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { descendantsOf } from "@r_masseater/repo-kit/syntax";
import { Array as Arr, Option, pipe } from "effect";

/**
 * Rule name under which destructured package namespaces are reported.
 * @hime5 msch.namespace-destructuring.rule
 */
const RULE: RuleName = "namespace-destructuring";

/**
 * Leading characters of a relative, subpath-import or absolute specifier, which point inside the
 * repository rather than at a package.
 * @hime5 msch.namespace-destructuring.local-specifier
 */
const LOCAL = /^[.#/]/u;

/**
 * Explains why destructuring a package namespace defeats tree shaking and how to rewrite the
 * access.
 */
const messageOf = (name: string): string =>
  `Destructuring ${name}, which comes from a package, makes the bundler keep everything ${name} exports. Write ${name}.<member> where it is used.`;

/**
 * Tells whether an import specifier names an installed package instead of a file of the repository.
 */
const isPackage = (specifier: Node): boolean =>
  isStringLiteral(specifier) && !LOCAL.test(specifier.text);

/**
 * Collects the local names that value imports from packages bind in a file, leaving type-only
 * imports out.
 */
const importedNames = (sourceFile: SourceFile): readonly string[] => {
  const bindings = pipe(
    sourceFile.statements,
    Arr.filter(isImportDeclaration),
    Arr.filter((declaration) => isPackage(declaration.moduleSpecifier)),
    Arr.map((declaration) => Option.fromUndefinedOr(declaration.importClause)),
    Arr.getSomes,
    Arr.filter((clause) => clause.phaseModifier !== SyntaxKind.TypeKeyword),
    Arr.map((clause) => Option.fromUndefinedOr(clause.namedBindings)),
    Arr.getSomes,
  );
  return pipe(
    bindings,
    Arr.flatMap((binding) => {
      if (binding.kind === SyntaxKind.NamespaceImport) {
        return [binding.name.text];
      }
      return pipe(
        binding.elements,
        Arr.filter((element) => !element.isTypeOnly),
        Arr.map((element) => element.name.text),
      );
    }),
  );
};

/**
 * Reads the identifier that an object binding pattern destructures, when its initializer is a plain
 * name.
 */
const destructuredName = (declaration: VariableDeclaration): Option.Option<string> => {
  if (declaration.name.kind !== SyntaxKind.ObjectBindingPattern) {
    return Option.none();
  }
  return pipe(
    Option.fromUndefinedOr(declaration.initializer),
    Option.filter(isIdentifier),
    Option.map((initializer) => initializer.text),
  );
};

/** Reports a declaration that destructures one of the imported package namespaces. */
const problemOf =
  (names: readonly string[]) =>
  (declaration: VariableDeclaration): Option.Option<Problem> =>
    pipe(
      destructuredName(declaration),
      Option.filter((name) => names.includes(name)),
      Option.map((name) => problemAt({ rule: RULE, message: messageOf(name) })),
      Option.map((report) => report(declaration)),
    );

/**
 * Finds every place in a file that destructures a namespace imported from a package, so the bundler
 * can still drop unused members.
 */
export const namespaceDestructuringIn =
  () =>
  (sourceFile: SourceFile): readonly Problem[] => {
    const names = importedNames(sourceFile);
    return pipe(
      descendantsOf(sourceFile),
      Arr.filter(isVariableDeclaration),
      Arr.map(problemOf(names)),
      Arr.getSomes,
    );
  };
