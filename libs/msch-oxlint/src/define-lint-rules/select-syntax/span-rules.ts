import { namingGenerator, removingArgument } from "#/define-lint-rules/autofix.ts";

import type { Restriction } from "./selector-rule.ts";

/** @hime5 msch.span-rules.effect-fn-selector */
const EFFECT_FN = 'CallExpression[callee.object.name="Effect"][callee.property.name="fn"]';

/** @hime5 msch.span-rules.curried-effect-fn-selector */
const CURRIED_EFFECT_FN =
  'CallExpression[callee.callee.object.name="Effect"][callee.callee.property.name="fn"]';

/** @hime5 msch.span-rules.anonymous-body-selector */
const ANONYMOUS_BODY = ":matches(FunctionExpression:not([id]), ArrowFunctionExpression)";

/** @hime5 msch.span-rules.rules */
export const SPAN_RULES: Readonly<Record<string, Restriction>> = {
  "effect-fn-unnamed": {
    repair: removingArgument,
    message:
      "Do not pass Effect.fn a name: its span is named after the generator function, so a string only repeats that name and drifts from it.",
    selectors: [`${EFFECT_FN} > :matches(Literal, TemplateLiteral).arguments:nth-child(1)`],
  },
  "effect-fn-named-generator": {
    repair: namingGenerator,
    message:
      "Give the generator of Effect.fn a name (function* placeOrder() { ... }), because its span is named after it and an anonymous one has no span.",
    selectors: [
      `${EFFECT_FN} > ${ANONYMOUS_BODY}.arguments:nth-child(1)`,
      `${EFFECT_FN} > ObjectExpression.arguments:nth-child(1) ~ ${ANONYMOUS_BODY}.arguments:nth-child(2)`,
      `${CURRIED_EFFECT_FN} > ${ANONYMOUS_BODY}.arguments:nth-child(1)`,
    ],
  },
};
