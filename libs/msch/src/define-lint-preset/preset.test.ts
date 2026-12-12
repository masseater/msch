import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as Arr, Option, pipe } from "effect";

import { lint } from "./preset.ts";

/** @hime5 msch.test.preset.authority */
const AUTHORITY = "libs/msch/AGENTS.md and repository#2281 Section 4";

/** @hime5 msch.test.preset.default-max-lines */
const DEFAULT_MAX_LINES = 500;

/** @hime5 msch.test.preset.test-max-lines */
const TEST_MAX_LINES = 1500;

/** @hime5 msch.test.preset.one-file */
const ONE_FILE = 1;

/** @hime5 msch.test.preset.missing-index */
const MISSING_INDEX = -1;

/** @hime5 msch.test.preset.cases */
const CASES = [{ rule: "effecttsgo/missing-pipeable-signature", expected: "off" }];

const observedAt = (observations: readonly Observation[], checkpoint: string): unknown => {
  for (const entry of observations) {
    if (entry.checkpoint === checkpoint) {
      return entry.value;
    }
  }
  return { missingCheckpoint: checkpoint };
};

/** @hime5 msch.test.preset.field-check */
interface FieldCheck {
  readonly observations: readonly Observation[];
  readonly checkpoint: string;
  readonly law: string;
  readonly expected: unknown;
}

const checkField = ({ observations, checkpoint, law, expected }: FieldCheck): Verdict =>
  differs(checkpoint, law, observedAt(observations, checkpoint), expected) ?? pass;

/** @hime5 msch.test.preset.max-lines-cases */
const MAX_LINES_CASES = [
  {
    defaultMax: ["error", { max: DEFAULT_MAX_LINES, skipComments: true, skipBlankLines: true }],
    testMax: ["error", { max: TEST_MAX_LINES, skipComments: true, skipBlankLines: true }],
    viteConfigMax: "off",
    testPrecedesViteConfig: true,
  },
];

oracleProperty({
  id: "msch.define-lint-preset.lint-missing-pipeable-signature",
  owns: ["src/define-lint-preset/preset.ts#lint"],
  law: {
    statement:
      "The shared lint preset keeps effecttsgo/missing-pipeable-signature turned off so exported Effect UI components are not falsely flagged.",
    authority: AUTHORITY,
    limits: "Checks the static lint preset rule table.",
  },
  histories: {
    enumerated: CASES,
  },
  model: (plan) => plan.expected,
  driver: (_plan, observe) => {
    observe("setting", lint.rules["effecttsgo/missing-pipeable-signature"]);
  },
  check: (_plan, observations, expected) =>
    checkField({
      observations,
      checkpoint: "setting",
      law: "missing-pipeable-signature is off",
      expected,
    }),
});

const maxLinesRuleOf = (
  entry: Option.Option<Readonly<{ readonly rules: Readonly<Record<string, unknown>> }>>,
): unknown =>
  Option.match(entry, {
    onNone: () => Option.getOrUndefined(Option.none()),
    onSome: (found) => {
      if ("eslint/max-lines" in found.rules) {
        return found.rules["eslint/max-lines"];
      }
      return Option.getOrUndefined(Option.none());
    },
  });

oracleProperty({
  id: "msch.define-lint-preset.lint-max-lines",
  owns: ["src/define-lint-preset/preset.ts#lint"],
  law: {
    statement:
      "The shared lint preset sets eslint/max-lines to 500 by default, raises it to 1500 for test files before vite.config.ts, and keeps it off for vite.config.ts.",
    authority: "repository#2370",
    limits: "Checks the static lint preset rules and override entries.",
  },
  histories: {
    enumerated: MAX_LINES_CASES,
  },
  model: (plan) => plan,
  driver: (_plan, observe) => {
    const testIndex = pipe(
      Option.toArray(
        Arr.findFirstIndex(
          lint.overrides,
          (entry) =>
            Arr.contains(entry.files, "**/*.test.ts") &&
            !Arr.contains(entry.files, "**/vite.config.ts") &&
            "eslint/max-lines" in entry.rules,
        ),
      ),
      Arr.head,
      Option.getOrElse(() => MISSING_INDEX),
    );
    const viteIndex = pipe(
      Option.toArray(
        Arr.findFirstIndex(
          lint.overrides,
          (entry) =>
            entry.files.length === ONE_FILE && Arr.contains(entry.files, "**/vite.config.ts"),
        ),
      ),
      Arr.head,
      Option.getOrElse(() => MISSING_INDEX),
    );
    observe("maxLines", {
      defaultMax: lint.rules["eslint/max-lines"],
      testMax: maxLinesRuleOf(Arr.get(lint.overrides, testIndex)),
      viteConfigMax: maxLinesRuleOf(Arr.get(lint.overrides, viteIndex)),
      testPrecedesViteConfig: testIndex > MISSING_INDEX && viteIndex > testIndex,
    });
  },
  check: (_plan, observations, expected) =>
    checkField({
      observations,
      checkpoint: "maxLines",
      law: "default max-lines is 500, test max-lines is 1500, and vite.config.ts stays off",
      expected,
    }),
});
