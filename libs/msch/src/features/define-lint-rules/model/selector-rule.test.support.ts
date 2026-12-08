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

/**
 * Runs lint rule cases on TypeScript code.
 * @hime5 msch.test.selector-rule.tester
 */
const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } });

/** Code a restriction must accept and code it must flag once or twice. */
export interface RestrictionCases {
  readonly name: string;
  readonly restriction: Restriction;
  readonly valid: readonly string[];
  readonly flaggedOnce: readonly string[];
  readonly flaggedTwice?: readonly string[];
}

/**
 * Expects a single finding in a flagged snippet.
 * @hime5 msch.test.selector-rule.once
 */
const ONCE = 1;

/**
 * Expects two findings in a flagged snippet.
 * @hime5 msch.test.selector-rule.twice
 */
const TWICE = 2;

/** A flagged snippet with the findings it should produce. */
interface Flagged {
  readonly code: string;
  readonly errors: { readonly message: string }[];
}

/** Pairs a snippet with the message expected the given number of times. */
const expecting =
  (message: string, times: number) =>
  (code: string): Flagged => ({
    code,
    errors: Arr.replicate({ message }, times),
  });

/** Runs a restriction against the snippets it must accept and flag. */
export const testRestriction = (cases: RestrictionCases): void => {
  const { message } = cases.restriction;
  const once = pipe(cases.flaggedOnce, Arr.map(expecting(message, ONCE)));
  const twice = pipe(cases.flaggedTwice ?? [], Arr.map(expecting(message, TWICE)));
  tester.run(cases.name, selectorRule(cases.restriction), {
    valid: [...cases.valid],
    invalid: [...once, ...twice],
  });
};

/** Snippets for one restriction picked by name from a rule set. */
export interface NamedRuleCases {
  readonly rules: Readonly<Record<string, Restriction>>;
  readonly name: string;
  readonly valid: readonly string[];
  readonly flaggedOnce: readonly string[];
  readonly flaggedTwice?: readonly string[];
}

/** Runs the restriction a rule set names against its snippets, failing when the name is missing. */
export const testNamedRule = (cases: NamedRuleCases): void => {
  testRestriction({
    ...cases,
    restriction: pipe(
      Rec.get(cases.rules, cases.name),
      Option.getOrThrowWith(() => new Error(`rule ${cases.name} is missing`)),
    ),
  });
};
