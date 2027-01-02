import { Array as Arr, pipe } from "effect";
import type { Context, ESTree, Rule } from "vite-plus/lint/plugins";

import { fixableWith } from "#/define-lint-rules/autofix.ts";

import { namingMembers } from "./namespace-repair.ts";

/** @hime5 msch.namespace-as-value.message */
const MESSAGE =
  "Import the members by name. A namespace import is only for code that uses the whole module as one value, such as Object.values(namespace).";

type Reference = ReturnType<
  Context["sourceCode"]["getDeclaredVariables"]
>[number]["references"][number];

const readsMember = ({ identifier }: Reference): boolean => {
  const { parent } = identifier;
  return (
    (parent.type === "MemberExpression" && parent.object === identifier) ||
    (parent.type === "TSQualifiedName" && parent.left === identifier)
  );
};

const onlyReadsMembers = (context: Context, node: ESTree.ImportNamespaceSpecifier): boolean =>
  pipe(
    context.sourceCode.getDeclaredVariables(node),
    Arr.flatMap((variable) => variable.references),
    Arr.every(readsMember),
  );

/** @hime5 msch.namespace-as-value.rule */
export const namespaceAsValue: Rule = {
  meta: { type: "suggestion", fixable: "code" },
  create: (context) => ({
    ImportNamespaceSpecifier: (node): void => {
      if (onlyReadsMembers(context, node)) {
        context.report(fixableWith({ node, message: MESSAGE }, namingMembers(context, node)));
      }
    },
  }),
};
