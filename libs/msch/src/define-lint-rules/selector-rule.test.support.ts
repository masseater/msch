import { Array as Arr, Option, Record as Rec, pipe } from "effect";
import { RuleTester } from "vite-plus/lint/plugins-dev";
import { describe, it } from "vite-plus/test";

import { selectorRule } from "./selector-rule.ts";
import type { Restriction } from "./selector-rule.ts";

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

/** @hime5 msch.test.selector-rule.tester */
const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } });

/** @hime5 msch.test.selector-rule.restriction-cases */
export interface RestrictionCases {
  readonly name: string;
  readonly restriction: Restriction;
  readonly valid: readonly string[];
  readonly flaggedOnce: readonly string[];
  readonly flaggedTwice?: readonly string[];
}

/** @hime5 msch.test.selector-rule.once */
const ONCE = 1;

/** @hime5 msch.test.selector-rule.twice */
const TWICE = 2;

/** @hime5 msch.test.selector-rule.flagged */
interface Flagged {
  readonly code: string;
  readonly errors: { readonly message: string }[];
}

const expecting =
  (message: string, times: number) =>
  (code: string): Flagged => ({
    code,
    errors: Arr.replicate({ message }, times),
  });

export const testRestriction = (cases: RestrictionCases): void => {
  const { message } = cases.restriction;
  const once = pipe(cases.flaggedOnce, Arr.map(expecting(message, ONCE)));
  const twice = pipe(cases.flaggedTwice ?? [], Arr.map(expecting(message, TWICE)));
  tester.run(cases.name, selectorRule(cases.restriction), {
    valid: [...cases.valid],
    invalid: [...once, ...twice],
  });
};

/** @hime5 msch.test.selector-rule.named-rule-cases */
export interface NamedRuleCases {
  readonly rules: Readonly<Record<string, Restriction>>;
  readonly name: string;
  readonly valid: readonly string[];
  readonly flaggedOnce: readonly string[];
  readonly flaggedTwice?: readonly string[];
}

export const testNamedRule = (cases: NamedRuleCases): void => {
  testRestriction({
    ...cases,
    restriction: pipe(
      Rec.get(cases.rules, cases.name),
      Option.getOrThrowWith(() => new Error(`rule ${cases.name} is missing`)),
    ),
  });
};
