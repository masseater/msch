import { Array as Arr, pipe } from "effect";
import type { Context, ESTree, Rule } from "vite-plus/lint/plugins";

/**
 * Tells the author to put export on each declaration instead of gathering names in an export list
 * at the end of the file.
 * @hime5 msch.inline-exports.message
 */
const MESSAGE =
  "export は宣言に付ける（export const・export function など）。ファイルの末尾で export { … } にまとめない。";

/**
 * Export kind that marks a type-only export.
 * @hime5 msch.inline-exports.type-kind
 */
const TYPE = "type";

/**
 * Definition kind the scope manager gives a class declaration.
 * @hime5 msch.inline-exports.class-name-kind
 */
const CLASS_NAME = "ClassName";

/**
 * Recognizes an export statement that only lists local names, with no declaration and no source
 * module.
 */
const isList = (node: ESTree.ExportNamedDeclaration): boolean =>
  node.declaration === null && node.source === null && !Arr.isReadonlyArrayEmpty(node.specifiers);

/**
 * Reads the local binding an export specifier refers to, whether written as an identifier or a
 * string.
 */
const localName = (specifier: ESTree.ExportSpecifier): string => {
  if (specifier.local.type === "Literal") {
    return specifier.local.value;
  }
  return specifier.local.name;
};

/** Tells whether every definition of a name in the file is a class declaration. */
const isClass = (context: Context, name: string): boolean =>
  pipe(
    context.sourceCode.scopeManager.scopes,
    Arr.flatMap((scope) => scope.variables),
    Arr.filter((variable) => variable.name === name),
    Arr.flatMap((variable) => variable.defs),
    (defs) =>
      Arr.isReadonlyArrayNonEmpty(defs) &&
      pipe(
        defs,
        Arr.every(({ type }) => type === CLASS_NAME),
      ),
  );

/**
 * Recognizes a type-only export of a class, the one list entry the rule allows because a class
 * cannot be exported as a type at its declaration.
 */
const isTypeOnlyClass =
  (context: Context, node: ESTree.ExportNamedDeclaration) =>
  (specifier: ESTree.ExportSpecifier): boolean =>
    (node.exportKind === TYPE || specifier.exportKind === TYPE) &&
    isClass(context, localName(specifier));

/**
 * Lint rule that reports export lists so that each export sits on its own declaration.
 * @hime5 msch.inline-exports.rule
 */
export const inlineExports: Rule = {
  meta: { type: "suggestion" },
  create: (context) => ({
    ExportNamedDeclaration: (node): void => {
      if (isList(node) && !pipe(node.specifiers, Arr.every(isTypeOnlyClass(context, node)))) {
        context.report({ node, message: MESSAGE });
      }
    },
  }),
};
