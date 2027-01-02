import { Option, Record as Rec, pipe } from "effect";
import { RuleTester } from "vite-plus/lint/plugins-dev";
import { describe, it } from "vite-plus/test";

import { selectorRule } from "./selector-rule.ts";
import type { Restriction } from "./selector-rule.ts";
import { SPAN_RULES } from "./span-rules.ts";

RuleTester.describe = (text, run): void => {
  describe(text, () => {
    run();
  });
};
RuleTester.it = (text, run): void => {
  it(text, () => {
    run();
  });
};

/** @hime5 msch.test.span-rules.tester */
const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } });

const restriction = (name: string): Restriction =>
  pipe(
    Rec.get(SPAN_RULES, name),
    Option.getOrThrowWith(() => new Error(`rule ${name} is missing`)),
  );

/** @hime5 msch.test.span-rules.unnamed */
const unnamed = restriction("effect-fn-unnamed");

/** @hime5 msch.test.span-rules.named-generator */
const namedGenerator = restriction("effect-fn-named-generator");

tester.run("effect-fn-unnamed", selectorRule(unnamed), {
  valid: [
    "const placeOrder = Effect.fn(function* placeOrder() {});",
    "const placeOrder = Effect.fn({ attributes: { shop: 1 } })(function* placeOrder() {});",
    'const name = "x"; const run = Other.fn("name");',
  ],
  invalid: [
    {
      code: 'const placeOrder = Effect.fn("placeOrder")(function* placeOrder() {});',
      output: "const placeOrder = Effect.fn(function* placeOrder() {});",
      errors: [{ message: unnamed.message }],
    },
    {
      code: "const placeOrder = Effect.fn(`orders.place`, { attributes: {} })(function* placeOrder() {});",
      output: "const placeOrder = Effect.fn({ attributes: {} })(function* placeOrder() {});",
      errors: [{ message: unnamed.message }],
    },
  ],
});

tester.run("effect-fn-named-generator", selectorRule(namedGenerator), {
  valid: [
    "const placeOrder = Effect.fn(function* placeOrder() {}, (effect) => effect);",
    "const placeOrder = Effect.fn({ self: this }, function* placeOrder() {});",
    "const placeOrder = Effect.fn({ attributes: {} })(function* placeOrder() {}, (effect) => effect);",
  ],
  invalid: [
    {
      code: "const placeOrder = Effect.fn(function* () {});",
      output: "const placeOrder = Effect.fn(function* placeOrder() {});",
      errors: [{ message: namedGenerator.message }],
    },
    {
      code: "const placeOrder = Effect.fn((id: string) => Effect.succeed(id));",
      errors: [{ message: namedGenerator.message }],
    },
    {
      code: "const placeOrder = Effect.fn({ self: this }, function* () {});",
      output: "const placeOrder = Effect.fn({ self: this }, function* placeOrder() {});",
      errors: [{ message: namedGenerator.message }],
    },
    {
      code: "const placeOrder = Effect.fn({ attributes: {} })(function* () {});",
      output: "const placeOrder = Effect.fn({ attributes: {} })(function* placeOrder() {});",
      errors: [{ message: namedGenerator.message }],
    },
  ],
});
