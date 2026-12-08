import { Array as Arr, Record as Rec, pipe } from "effect";
import type { ESTree, Rule } from "vite-plus/lint/plugins";

/** AST selectors that are forbidden and the message reported at each match. */
export interface Restriction {
  readonly message: string;
  readonly selectors: readonly string[];
}

/**
 * Builds a lint rule reporting every node any of the selectors match, so a ban can be declared as
 * data.
 */
export const selectorRule = (restriction: Restriction): Rule => ({
  meta: { type: "problem" },
  create: (context) =>
    pipe(
      Arr.dedupe(restriction.selectors),
      Arr.map((selector) => [selector, selector] as const),
      Rec.fromEntries,
      Rec.map(() => (node: ESTree.Node): void => {
        context.report({ node, message: restriction.message });
      }),
    ),
});
