import { Array as Arr, pipe } from "effect";
import type { Context, ESTree, Rule } from "vite-plus/lint/plugins";

/**
 * Report text asking for named imports unless the whole module is used as a value.
 * @hime5 msch.namespace-as-value.message
 */
const MESSAGE =
  "Import the members by name. A namespace import is only for code that uses the whole module as one value, such as Object.values(namespace).";

/** A use of a variable that the scope analysis found. */
type Reference = ReturnType<
  Context["sourceCode"]["getDeclaredVariables"]
>[number]["references"][number];

/** Tells whether a use only reads a member of the namespace, in a value or a type. */
const readsMember = ({ identifier }: Reference): boolean => {
  const { parent } = identifier;
  return (
    (parent.type === "MemberExpression" && parent.object === identifier) ||
    (parent.type === "TSQualifiedName" && parent.left === identifier)
  );
};

/** Tells whether a namespace import is only ever used to reach its members. */
const onlyReadsMembers = (context: Context, node: ESTree.ImportNamespaceSpecifier): boolean =>
  pipe(
    context.sourceCode.getDeclaredVariables(node),
    Arr.flatMap((variable) => variable.references),
    Arr.every(readsMember),
  );

/**
 * Lint rule that reports namespace imports that could be named imports.
 * @hime5 msch.namespace-as-value.rule
 */
export const namespaceAsValue: Rule = {
  meta: { type: "suggestion" },
  create: (context) => ({
    ImportNamespaceSpecifier: (node): void => {
      if (onlyReadsMembers(context, node)) {
        context.report({ node, message: MESSAGE });
      }
    },
  }),
};
