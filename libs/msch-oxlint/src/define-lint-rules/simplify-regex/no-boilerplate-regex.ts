import { RegExpParser } from "@eslint-community/regexpp";
import type { AST } from "@eslint-community/regexpp";
import { Array as Arr, Option, Predicate, String as Str, pipe } from "effect";
import type { ESTree, Rule } from "vite-plus/lint/plugins";

import { fixableWith } from "#/define-lint-rules/autofix.ts";

import { isPathExtensionPattern, isUrlSchemePattern } from "./boilerplate-regex-matchers.ts";
import { singleSequenceOf } from "./regex-pattern-expand.ts";
import { matchingFixedText } from "./regex-repair.ts";

/** @hime5 msch.no-boilerplate-regex.usage */
type Usage = "general" | "replace" | "replace-all" | "split";

/** @hime5 msch.no-boilerplate-regex.start */
const START = 0;

/** @hime5 msch.no-boilerplate-regex.vacant */
const VACANT = 0;

/** @hime5 msch.no-boilerplate-regex.alone */
const ALONE = 1;

/** @hime5 msch.no-boilerplate-regex.head */
const HEAD = 1;

/** @hime5 msch.no-boilerplate-regex.tail */
const TAIL = 1;

/** @hime5 msch.no-boilerplate-regex.after-head */
const AFTER_HEAD = 1;

/** @hime5 msch.no-boilerplate-regex.parser */
const regexParser = new RegExpParser();

/** @hime5 msch.no-boilerplate-regex.messages */
const MESSAGES = {
  urlScheme:
    "Use URL.canParse or new URL (or URLPattern) to inspect or validate URL schemes instead of a regular expression.",
  pathExtension:
    "Use pathe, @r_masseater/quinvaro, or effect/Path to inspect or strip file extensions instead of a regular expression.",
  exact:
    "Use === for an exact fixed-string comparison instead of a regular expression without metacharacters.",
  startsWith:
    "Use Str.startsWith for a fixed-string prefix check instead of a regular expression without metacharacters.",
  endsWith:
    "Use Str.endsWith for a fixed-string suffix check instead of a regular expression without metacharacters.",
  split:
    "Use Str.split with a fixed string instead of a regular expression without metacharacters.",
  replace:
    "Use Str.replace with a fixed string instead of a regular expression without metacharacters.",
  replaceAll:
    "Use Str.replaceAll with a fixed string instead of a regular expression without metacharacters.",
  includes:
    "Use Str.includes, Str.split, or Str.replace/Str.replaceAll with a fixed string instead of a regular expression without metacharacters.",
} as const;

const parsePatternAst = (pattern: string, flags: string): Option.Option<AST.Pattern> =>
  Option.liftThrowable(() =>
    regexParser.parsePattern(pattern, START, pattern.length, {
      unicode: Str.includes("u")(flags),
      unicodeSets: Str.includes("v")(flags),
    }),
  )();

const isPureLiteralNode = (node: AST.Element): boolean => {
  if (node.type === "Character") {
    return true;
  }
  if (
    node.type === "Group" &&
    Predicate.isNull(node.modifiers) &&
    node.alternatives.length === ALONE
  ) {
    return Option.exists(Arr.head(node.alternatives), (alternative) =>
      pipe(alternative.elements, Arr.every(isPureLiteralNode)),
    );
  }
  return false;
};

const unanchoredFixedMessage = (usage: Usage): string => {
  if (usage === "split") {
    return MESSAGES.split;
  }
  if (usage === "replace-all") {
    return MESSAGES.replaceAll;
  }
  if (usage === "replace") {
    return MESSAGES.replace;
  }
  return MESSAGES.includes;
};

const fixedStringMessage = (hasStart: boolean, hasEnd: boolean, usage: Usage): string => {
  if (!hasStart && !hasEnd) {
    return unanchoredFixedMessage(usage);
  }
  if (hasStart && hasEnd) {
    return MESSAGES.exact;
  }
  if (hasStart) {
    return MESSAGES.startsWith;
  }
  return MESSAGES.endsWith;
};

const stripBoundaryAnchors = (
  items: readonly AST.Element[],
  hasStart: boolean,
  hasEnd: boolean,
): readonly AST.Element[] => {
  let core = items;
  if (hasStart) {
    core = Arr.drop(core, HEAD);
  }
  if (hasEnd) {
    core = Arr.dropRight(core, TAIL);
  }
  return core;
};

const boundaryAnchors = (
  items: readonly AST.Element[],
): { readonly hasStart: boolean; readonly hasEnd: boolean } => ({
  hasStart: Option.exists(
    Arr.head(items),
    (item) => item.type === "Assertion" && item.kind === "start",
  ),
  hasEnd: Option.exists(
    Arr.last(items),
    (item) => item.type === "Assertion" && item.kind === "end",
  ),
});

const classifyFixedString = (
  pattern: AST.Pattern,
  flags: string,
  usage: Usage,
): Option.Option<string> => {
  if (Str.includes("y")(flags) || Str.includes("i")(flags)) {
    return Option.none();
  }
  return Option.flatMap(singleSequenceOf(pattern), (items) => {
    const { hasStart, hasEnd } = boundaryAnchors(items);
    if ((hasStart || hasEnd) && Str.includes("m")(flags)) {
      return Option.none();
    }
    const core = stripBoundaryAnchors(items, hasStart, hasEnd);
    if (
      (!hasStart && !hasEnd && core.length === VACANT) ||
      !pipe(core, Arr.every(isPureLiteralNode))
    ) {
      return Option.none();
    }
    return Option.some(fixedStringMessage(hasStart, hasEnd, usage));
  });
};

const usageForMethod = (method: string, flags: string): Usage => {
  if (method === "split") {
    return "split";
  }
  if (method === "replaceAll") {
    return "replace-all";
  }
  if (method === "replace") {
    if (Str.includes("g")(flags)) {
      return "replace-all";
    }
    return "replace";
  }
  return "general";
};

const usageOf = (node: ESTree.Node, flags: string): Usage => {
  const { parent } = node;
  if (
    Predicate.isNullish(parent) ||
    parent.type !== "CallExpression" ||
    parent.callee.type !== "MemberExpression" ||
    parent.callee.computed ||
    parent.callee.property.type !== "Identifier" ||
    !Option.contains(Arr.head(parent.arguments), node)
  ) {
    return "general";
  }
  return usageForMethod(parent.callee.property.name, flags);
};

const diagnosticFor = (pattern: string, flags: string, usage: Usage): Option.Option<string> =>
  Option.flatMap(parsePatternAst(pattern, flags), (ast) => {
    if (isUrlSchemePattern(ast)) {
      return Option.some(MESSAGES.urlScheme);
    }
    if (isPathExtensionPattern(ast, flags)) {
      return Option.some(MESSAGES.pathExtension);
    }
    return classifyFixedString(ast, flags, usage);
  });

const staticStringLiteral = (arg: Option.Option<ESTree.Argument>): Option.Option<string> =>
  pipe(
    arg,
    Option.flatMap((node) => {
      if (node.type === "Literal" && Predicate.isString(node.value)) {
        return Option.some(node.value);
      }
      return Option.none();
    }),
  );

const staticRegExpCall = (
  node: ESTree.CallExpression | ESTree.NewExpression,
): Option.Option<{ readonly pattern: string; readonly flags: string }> => {
  if (node.callee.type !== "Identifier" || node.callee.name !== "RegExp") {
    return Option.none();
  }
  const pattern = staticStringLiteral(Arr.head(node.arguments));
  if (Option.isNone(pattern)) {
    return Option.none();
  }
  const secondArg = Arr.get(node.arguments, AFTER_HEAD);
  if (Option.isNone(secondArg)) {
    return Option.some({ pattern: pattern.value, flags: "" });
  }
  return pipe(
    staticStringLiteral(secondArg),
    Option.map((flags) => ({ pattern: pattern.value, flags })),
  );
};

/** @hime5 msch.no-boilerplate-regex.rule */
export const noBoilerplateRegex: Rule = {
  meta: { type: "problem", fixable: "code" },
  create: (context) => {
    const check = (node: ESTree.Node, pattern: string, flags: string): void => {
      const message = diagnosticFor(pattern, flags, usageOf(node, flags));
      if (Option.isSome(message)) {
        const repair = pipe(
          parsePatternAst(pattern, flags),
          Option.flatMap((ast) => matchingFixedText({ node, pattern: ast, flags })),
        );
        context.report(fixableWith({ node, message: message.value }, repair));
      }
    };
    const checkRegExpCall = (node: ESTree.CallExpression | ESTree.NewExpression): void => {
      const spec = staticRegExpCall(node);
      if (Option.isSome(spec)) {
        check(node, spec.value.pattern, spec.value.flags);
      }
    };
    return {
      Literal: (node): void => {
        if ("regex" in node && Predicate.isNotUndefined(node.regex)) {
          check(node, node.regex.pattern, node.regex.flags);
        }
      },
      NewExpression: checkRegExpCall,
      CallExpression: checkRegExpCall,
    };
  },
};
