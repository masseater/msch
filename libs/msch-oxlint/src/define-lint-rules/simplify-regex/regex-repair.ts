import type { AST } from "@eslint-community/regexpp";
import { Array as Arr, Option, String as Str, pipe } from "effect";
import type { ESTree } from "vite-plus/lint/plugins";

import { nameOf, nodeOf } from "#/define-lint-rules/autofix.ts";
import type { Repair } from "#/define-lint-rules/autofix.ts";

import { singleSequenceOf } from "./regex-pattern-expand.ts";

/** @hime5 msch.regex-repair.methods */
const METHODS: readonly string[] = ["replace", "replaceAll", "split"];

/** @hime5 msch.regex-repair.replace-method */
const REPLACE = "replace";

/** @hime5 msch.regex-repair.replace-all-method */
const REPLACE_ALL = "replaceAll";

/** @hime5 msch.regex-repair.escaped */
const ESCAPED: readonly string[] = ['"', "\\", "\n", "\r"];

const characterOf = (element: AST.Element): Option.Option<string> =>
  pipe(
    Option.liftPredicate(element, (found) => found.type === "Character"),
    Option.map(({ value }) => String.fromCodePoint(value)),
    Option.filter((character) => !Arr.contains(ESCAPED, character)),
  );

const fixedText = (pattern: AST.Pattern): Option.Option<string> =>
  pipe(
    singleSequenceOf(pattern),
    Option.flatMap((elements) => pipe(elements, Arr.map(characterOf), Option.all)),
    Option.map(Arr.join("")),
  );

/** @hime5 msch.regex-repair.regex */
export interface Regex {
  readonly node: ESTree.Node;
  readonly pattern: AST.Pattern;
  readonly flags: string;
}

export const matchingFixedText = ({ node, pattern, flags }: Regex): Option.Option<Repair> =>
  Option.gen(function* matchFixedText() {
    const call = yield* nodeOf("CallExpression")(node.parent);
    const { property } = yield* nodeOf("MemberExpression")(call.callee);
    const method = yield* pipe(
      nameOf(property),
      Option.filter((name) => Arr.contains(METHODS, name)),
    );
    const text = yield* fixedText(pattern);
    const replacesAll = method === REPLACE && Str.includes("g")(flags);
    yield* Option.liftPredicate(call, (found) => Option.contains(Arr.head(found.arguments), node));
    return (fixer) => {
      const literal = fixer.replaceText(node, `"${text}"`);
      if (replacesAll) {
        return [literal, fixer.replaceText(property, REPLACE_ALL)];
      }
      return literal;
    };
  });
