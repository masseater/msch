import { Array as Arr, Record as Rec, pipe } from "effect";
import type { ESTree, Rule } from "vite-plus/lint/plugins";

/** @hime5 msch.selector-rule.restriction */
export interface Restriction {
  readonly message: string;
  readonly selectors: readonly string[];
}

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
