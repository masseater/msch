import type { ESTree, Rule } from "vite-plus/lint/plugins";

/** @hime5 msch.wiring-only-commands.message Explains that a command file holds only imports and the call starting it, so its logic lives in a slice covered by tests and checks. */
const MESSAGE =
  "Keep a command file to its imports and the call that starts the command. Put functions and classes in a slice under src, where the same lint rules, tests and unused-code checks cover them as any other code.";

/** @hime5 msch.wiring-only-commands.rule Lint rule that reports any function or class written in a command file. */
export const wiringOnlyCommands: Rule = {
  meta: { type: "problem" },
  create: (context) => {
    const report = (node: ESTree.Node): void => {
      context.report({ node, message: MESSAGE });
    };
    return {
      FunctionDeclaration: report,
      FunctionExpression: report,
      ArrowFunctionExpression: report,
      ClassDeclaration: report,
      ClassExpression: report,
    };
  },
};
