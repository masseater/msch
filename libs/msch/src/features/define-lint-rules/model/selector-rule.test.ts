import { testRestriction } from "./selector-rule.test.support.ts";

testRestriction({
  name: "selectorRule",
  restriction: {
    message: "Call neither once nor named.",
    selectors: [
      'CallExpression[callee.name="once"]',
      'CallExpression[callee.name="once"]',
      'Identifier[name="named"]',
    ],
  },
  valid: ["other();\n", "const result = run(1);\n"],
  flaggedOnce: ["once();\n", "named;\n"],
  flaggedTwice: ["once(named);\n", "named(); once();\n"],
});
