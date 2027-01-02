import { Option } from "effect";
import type { Rule, Visitor } from "vite-plus/lint/plugins";

import { fixableWith } from "#/define-lint-rules/autofix.ts";
import type { FunctionNode } from "#/define-lint-rules/body-nodes.ts";

import { writingEffectFn } from "./effect-fn-repair.ts";
import { returnedGen } from "./returned-gen.ts";

/** @hime5 msch.effect-gen-in-fn.message */
const MESSAGE =
  "This function only returns Effect.gen, which records no span. Write it with Effect.fn(function* name(...) { ... }), whose span is named after the function, and pass the steps after Effect.gen as its further arguments without Effect.withSpan. Where a span is not wanted, write it with Effect.fnUntraced.";

/** @hime5 msch.effect-gen-in-fn.rule */
export const effectGenInFn: Rule = {
  meta: { type: "suggestion", fixable: "code" },
  create: (context): Visitor => {
    const check = (node: FunctionNode): void => {
      const found = returnedGen(node);
      if (Option.isSome(found)) {
        context.report(
          fixableWith({ node, message: MESSAGE }, writingEffectFn(context, found.value)),
        );
      }
    };
    return {
      ArrowFunctionExpression: check,
      FunctionDeclaration: check,
      FunctionExpression: check,
    };
  },
};
