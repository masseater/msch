import { Array as Arr, pipe } from "effect";
import type { Context, ESTree, Rule } from "vite-plus/lint/plugins";

/** @hime5 msch.inline-exports.message Tells the author to put export on each declaration instead of gathering names in an export list at the end of the file. */
const MESSAGE =
  "export は宣言に付ける（export const・export function など）。ファイルの末尾で export { … } にまとめない。";

/** @hime5 msch.inline-exports.type-kind Export kind that marks a type-only export. */
const TYPE = "type";

/** @hime5 msch.inline-exports.class-name-kind Definition kind the scope manager gives a class declaration. */
const CLASS_NAME = "ClassName";

const isList = (node: ESTree.ExportNamedDeclaration): boolean =>
  node.declaration === null && node.source === null && !Arr.isReadonlyArrayEmpty(node.specifiers);

const localName = (specifier: ESTree.ExportSpecifier): string => {
  if (specifier.local.type === "Literal") {
    return specifier.local.value;
  }
  return specifier.local.name;
};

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

const isTypeOnlyClass =
  (context: Context, node: ESTree.ExportNamedDeclaration) =>
  (specifier: ESTree.ExportSpecifier): boolean =>
    (node.exportKind === TYPE || specifier.exportKind === TYPE) &&
    isClass(context, localName(specifier));

/** @hime5 msch.inline-exports.rule Lint rule that reports export lists so that each export sits on its own declaration. */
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
