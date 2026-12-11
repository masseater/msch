import { Array as Arr, Option, Predicate } from "effect";
import type { ESTree, Rule } from "vite-plus/lint/plugins";

import { isTestFilename, isTestSpecifier } from "./path-kind.ts";
import { staticStringOf, unwrapExpression } from "./static-values.ts";

/** @hime5 msch.oracle-rules.no-test-exports-or-imports.require-name */
const REQUIRE_NAME = "require";

/** @hime5 msch.oracle-rules.no-test-exports-or-imports.messages */
const MESSAGES = {
  exportInTest:
    "Test files (*.test.{ts,tsx} and *.boundary.test.{ts,tsx}) must not export any bindings. Remove the export or move shared fixtures into a production module or public package subpath.",
  importTest:
    "Importing a test file is forbidden because tests are entry points, not reusable modules. Move shared helpers or fixtures into a production module or package export and import from there.",
} as const;

const reportIfTestSpecifier = (
  report: (node: ESTree.Node, message: string) => void,
  node: ESTree.Node,
  specifierNode: ESTree.Node,
): void => {
  const specifier = staticStringOf(specifierNode);
  if (Option.isSome(specifier) && isTestSpecifier(specifier.value)) {
    report(node, MESSAGES.importTest);
  }
};

/** @hime5 msch.oracle-rules.no-test-exports-or-imports.rule */
export const noTestExportsOrImports: Rule = {
  meta: { type: "problem" },
  create: (context) => {
    const inTestFile = isTestFilename(context.filename);
    const report = (node: ESTree.Node, message: string): void => {
      context.report({ node, message });
    };

    return {
      ExportNamedDeclaration: (node): void => {
        if (inTestFile) {
          report(node, MESSAGES.exportInTest);
          return;
        }
        if (Predicate.isNotNull(node.source)) {
          reportIfTestSpecifier(report, node, node.source);
        }
      },
      ExportDefaultDeclaration: (node): void => {
        if (inTestFile) {
          report(node, MESSAGES.exportInTest);
        }
      },
      ExportAllDeclaration: (node): void => {
        if (inTestFile) {
          report(node, MESSAGES.exportInTest);
          return;
        }
        reportIfTestSpecifier(report, node, node.source);
      },
      ImportDeclaration: (node): void => {
        reportIfTestSpecifier(report, node, node.source);
      },
      ImportExpression: (node): void => {
        reportIfTestSpecifier(report, node, node.source);
      },
      CallExpression: (node): void => {
        const callee = unwrapExpression(node.callee);
        if (callee.type !== "Identifier" || callee.name !== REQUIRE_NAME) {
          return;
        }
        const firstArg = Arr.head(node.arguments);
        if (Option.isSome(firstArg)) {
          reportIfTestSpecifier(report, node, firstArg.value);
        }
      },
    };
  },
};
