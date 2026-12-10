import { Array as Arr, Option, pipe } from "effect";
import { expect, it } from "vite-plus/test";

import decisionPlugin from "./decision-rules.ts";
import { decisionRules } from "./lint.config.ts";
import { lint } from "./preset.ts";

/** @hime5 msch.test.decision-rules.rule-id */
const RULE_ID = "read-structure-not-pattern";

/** @hime5 msch.test.decision-rules.full-rule-name */
const FULL_RULE_NAME = "stack/read-structure-not-pattern";

it("registers read-structure-not-pattern in the stack decision plugin", () => {
  expect(decisionPlugin.meta.name).toBe("stack");
  expect(RULE_ID in decisionPlugin.rules).toBe(true);
});

it("enables stack/read-structure-not-pattern as error on production files only", () => {
  expect(decisionRules[FULL_RULE_NAME]).toBe("error");

  const decisionOverride = pipe(
    lint.overrides,
    Arr.findFirst((override) => FULL_RULE_NAME in override.rules),
  );
  const excludeFiles = pipe(
    decisionOverride,
    Option.flatMap((override) => {
      if ("excludeFiles" in override) {
        return Option.some(override.excludeFiles);
      }
      return Option.none();
    }),
    Option.getOrElse((): readonly string[] => []),
  );

  expect(Option.isSome(decisionOverride)).toBe(true);
  expect(excludeFiles).toContain("**/*.test.ts");
});

it("enables msch-lint/no-boilerplate-regex as error by default", () => {
  expect(lint.rules["msch-lint/no-boilerplate-regex"]).toBe("error");
});
