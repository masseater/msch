import { Array as Arr, Option, pipe } from "effect";
import type { ESTree, Rule, Visitor } from "vite-plus/lint/plugins";

import { isOraclePropertyCall, oracleOptionsObjectOf } from "./ast-walk.ts";
import type { Finding } from "./ast-walk.ts";

/** @hime5 msch.oracle-rules.options-rule.judge-options */
type JudgeOptions = (options: ESTree.ObjectExpression) => readonly Finding[];

const nothing: JudgeOptions = () => [];

export const optionsRuleOf = (judgeIn: (program: ESTree.Program) => JudgeOptions): Rule => ({
  meta: { type: "problem" },
  create: (context): Visitor => {
    let judge = nothing;
    return {
      Program: (program): void => {
        judge = judgeIn(program);
      },
      CallExpression: (node): void => {
        if (!isOraclePropertyCall(node)) {
          return;
        }
        for (const found of pipe(Option.toArray(oracleOptionsObjectOf(node)), Arr.flatMap(judge))) {
          context.report({ ...found });
        }
      },
    };
  },
});
