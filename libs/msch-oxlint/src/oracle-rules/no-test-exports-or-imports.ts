import { unwrapExpression } from "@r_masseater/msch-workspace/read-estree";
import { Array as Arr, Option, Predicate } from "effect";
import type { ESTree, Rule } from "vite-plus/lint/plugins";

import {
  isTestFilename,
  isTestFixtureFilename,
  isTestFixtureSpecifier,
  isTestSpecifier,
} from "./path-kind.ts";
import { staticStringOf } from "./static-strings.ts";

/** @hime5 msch.oracle-rules.no-test-exports-or-imports.require-name */
const REQUIRE_NAME = "require";

/** @hime5 msch.oracle-rules.no-test-exports-or-imports.messages */
const MESSAGES = {
  exportInTest:
    "Test files (*.test.{ts,tsx} and *.boundary.test.{ts,tsx}) must not export any bindings. Remove the export or move pure value data into <name>.test.fixture.ts or shared runtime harnesses into a public package subpath.",
  importTest:
    "Importing a test file (or importing <name>.test.fixture.ts from production code) is forbidden.",
} as const;

const makeSpecifierChecker =
  (inProductionFile: boolean) =>
  (
    report: (node: ESTree.Node, message: string) => void,
    node: ESTree.Node,
    specifierNode: ESTree.Node,
  ): void => {
    const specifier = staticStringOf(specifierNode);
    if (Option.isNone(specifier)) {
      return;
    }
    if (
      isTestSpecifier(specifier.value) ||
      (inProductionFile && isTestFixtureSpecifier(specifier.value))
    ) {
      report(node, MESSAGES.importTest);
    }
  };

/** @hime5 msch.oracle-rules.no-test-exports-or-imports.rule */
export const noTestExportsOrImports: Rule = {
  meta: { type: "problem" },
  create: (context) => {
    const inTestFile = isTestFilename(context.filename);
    const inProductionFile = !inTestFile && !isTestFixtureFilename(context.filename);
    const reportIfTestSpecifier = makeSpecifierChecker(inProductionFile);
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
