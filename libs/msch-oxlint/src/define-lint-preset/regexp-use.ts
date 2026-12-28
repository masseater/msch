import { childNodesOf, memberSegmentOf } from "@r_masseater/msch-workspace/read-estree";
import { Array as Arr, Option, Predicate, pipe } from "effect";
import type { ESTree } from "vite-plus/lint/plugins";

/** @hime5 msch.regexp-use.regexp-constructor */
const REGEXP_CONSTRUCTOR = "RegExp";

/** @hime5 msch.regexp-use.string-pattern-methods */
const STRING_PATTERN_METHODS: readonly string[] = ["match", "matchAll", "search"];

const isRegexLiteral = (node: ESTree.Node): boolean =>
  node.type === "Literal" && "regex" in node && Predicate.isNotUndefined(node.regex);

const constructsRegExp = (node: ESTree.Node): boolean =>
  (node.type === "NewExpression" || node.type === "CallExpression") &&
  node.callee.type === "Identifier" &&
  node.callee.name === REGEXP_CONSTRUCTOR;

const isStringExpression = (node: ESTree.Node): boolean =>
  node.type === "TemplateLiteral" || (node.type === "Literal" && Predicate.isString(node.value));

const compilesStringPattern = (node: ESTree.Node): boolean =>
  node.type === "CallExpression" &&
  node.callee.type === "MemberExpression" &&
  pipe(
    memberSegmentOf(node.callee),
    Option.exists((method) => Arr.contains(STRING_PATTERN_METHODS, method)),
  ) &&
  pipe(
    Arr.head(node.arguments),
    Option.exists((argument) => isStringExpression(argument)),
  );

const appliesRegExp = (node: ESTree.Node): boolean =>
  isRegexLiteral(node) || constructsRegExp(node) || compilesStringPattern(node);

export const appliesRegExpIn = (root: ESTree.Node): boolean => {
  const stack: ESTree.Node[] = [root];
  for (let node = stack.pop(); Predicate.isNotUndefined(node); node = stack.pop()) {
    if (appliesRegExp(node)) {
      return true;
    }
    stack.push(...childNodesOf(node));
  }
  return false;
};
