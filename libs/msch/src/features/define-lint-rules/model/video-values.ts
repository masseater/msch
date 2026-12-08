import { Array as Arr, Option, Record as Rec, pipe } from "effect";
import type { Context, ESTree } from "vite-plus/lint/plugins";

import type { ObjectExpression, Property } from "./video-script-ast.ts";
import { asObject, propertyOf } from "./video-script-ast.ts";

/**
 * Index of the start offset in an object's source range, where a missing entry is inserted after
 * the opening brace.
 * @hime5 msch.video-values.range-start
 */
const START = 0;

/**
 * Width of the opening brace after which a missing entry is inserted.
 * @hime5 msch.video-values.next
 */
const NEXT = 1;

/**
 * Object of a video script, the entries a series requires it to hold, and where to insert missing
 * ones.
 */
export interface ValuesCheck {
  readonly context: Context;
  readonly object: ObjectExpression;
  readonly values: Readonly<Record<string, string>>;
  readonly name: string;
  readonly before: Option.Option<ESTree.Node>;
}

/** Reads the exact source text of a node. */
export const textOf =
  (context: Context) =>
  (node: ESTree.Node): string =>
    context.sourceCode.getText(node);

/**
 * Picks the part of a property's value to compare, the spread inside an object value when there is
 * one.
 */
const valueTarget = (property: Property): ESTree.Node =>
  pipe(
    asObject(property.value),
    Option.flatMap(({ properties }) =>
      Arr.findFirst(
        properties,
        (part): part is ESTree.SpreadElement => part.type === "SpreadElement",
      ),
    ),
    Option.match({ onNone: () => property.value, onSome: ({ argument }) => argument }),
  );

/** Reports a required entry that an object lacks, with a fix that inserts it. */
const reportMissing = (
  { context, object, before }: ValuesCheck,
  {
    key,
    expected,
    data,
  }: Readonly<{ key: string; expected: string; data: Readonly<Record<string, string>> }>,
): void => {
  context.report({
    node: object,
    messageId: "value",
    data,
    fix: (fixer) =>
      Option.match(before, {
        onNone: () =>
          fixer.insertTextAfterRange(
            [object.range[START], object.range[START] + NEXT],
            ` ${key}: ${expected},`,
          ),
        onSome: (node) => fixer.insertTextBefore(node, `${key}: ${expected},\n  `),
      }),
  });
};

/**
 * Reports one required entry that is missing or written with another value, with a fix that writes
 * the expected source.
 */
const checkValue =
  (check: ValuesCheck) =>
  ([key, expected]: readonly [string, string]): void => {
    const { context, object, name } = check;
    const data = { series: name, key, expected };
    const property = propertyOf(key)(object);
    if (Option.isNone(property)) {
      reportMissing(check, { key, expected, data });
      return;
    }
    const target = valueTarget(property.value);
    if (textOf(context)(target) !== expected) {
      context.report({
        node: target,
        messageId: "value",
        data,
        fix: (fixer) => fixer.replaceText(target, expected),
      });
    }
  };

/**
 * Checks that an object of a video script holds every entry a series requires, with fixes for any
 * that differ.
 */
export const checkValues = (check: ValuesCheck): void => {
  for (const entry of Rec.toEntries(check.values)) {
    checkValue(check)(entry);
  }
};
