import { Array as Arr } from "effect";
import type { ESTree, Rule, Visitor } from "vite-plus/lint/plugins";

import { moduleFunctions } from "#/define-lint-rules/body-nodes.ts";
import { referencesOf } from "#/define-lint-rules/read-types/variable-references.ts";
import { typedRuleOf } from "#/define-lint-rules/typed-rule.ts";
import type { ParserServices, TypedContext } from "#/define-lint-rules/typed-rule.ts";

import type { Impurity } from "./body-impurity.ts";
import { impuritiesOf } from "./impurity.ts";

/** @hime5 msch.plain-function-is-pure.messages */
const MESSAGES = {
  throws:
    "`{{name}}` is a plain function and throws or catches, which its type does not say. Write it with Effect.fn and fail with a Schema.TaggedError; take an exception of other code with Effect.try.",
  noValue:
    "`{{name}}` is a plain function that returns no value, so all it does is an effect its type does not say. Write it with Effect.fn.",
  promise:
    "`{{name}}` returns a Promise, whose failures its type does not say. Write it with Effect.fn, and take the Promise of other code with Effect.tryPromise.",
  nullable: "`{{name}}` returns null or undefined for a missing value. Return an Option.",
  environment:
    "`{{name}}` is a plain function and touches the page or the global object, which its type does not say. Write it with Effect.fn.",
  moduleState:
    "`{{name}}` is a plain function and changes a value of the module, which every caller then shares unseen. Keep the state in a Ref or a Cache of a Context.Service.",
  runsEffect:
    "`{{name}}` runs an Effect inside a plain function, which hides its failures and services. Return the Effect, and run it in a function whose type a package decides or in the statement that starts the program.",
  unknownGuard:
    "`{{name}}` checks an unknown value by hand, and nothing checks that the test matches the type. Use Schema.is or a function of Predicate.",
} as const satisfies Readonly<Record<Impurity, string>>;

const visitorOf = (context: TypedContext, services: ParserServices): Visitor => ({
  Program: (program: ESTree.Program): void => {
    const functions = moduleFunctions(program);
    if (Arr.isReadonlyArrayEmpty(functions)) {
      return;
    }
    const findingsOf = impuritiesOf(context, services, referencesOf(context));
    for (const found of functions) {
      for (const { kind, node } of findingsOf(found)) {
        context.report({ node, messageId: kind, data: { name: found.name } });
      }
    }
  },
});

/** @hime5 msch.plain-function-is-pure.rule */
export const plainFunctionIsPure: Rule = typedRuleOf({
  meta: { type: "problem", messages: MESSAGES },
  visitorOf,
});
