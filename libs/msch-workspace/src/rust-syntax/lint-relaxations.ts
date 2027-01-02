import { Array as Arr, Option, String as Str, pipe } from "effect";

import type { readTree } from "#/tree-sitter/index.ts";

type SyntaxNode = Parameters<Parameters<typeof readTree>[0]["read"]>[0];

/** @hime5 msch.lint-relaxations.allowed */
const ALLOWED = "allow";

/** @hime5 msch.lint-relaxations.expected */
const EXPECTED = "expect";

/** @hime5 msch.lint-relaxations.relaxation */
export interface LintRelaxation {
  readonly level: string;
  readonly lints: readonly string[];
  readonly reasoned: boolean;
  readonly inner: boolean;
  readonly line: number;
  readonly column: number;
}

/** @hime5 msch.lint-relaxations.conditional */
const CONDITIONAL = "cfg_attr";

/** @hime5 msch.lint-relaxations.tokens */
const TOKENS = "token_tree";

/** @hime5 msch.lint-relaxations.attribute */
const ATTRIBUTE = "attribute";

/** @hime5 msch.lint-relaxations.inner-attribute */
const INNER_ATTRIBUTE = "inner_attribute_item";

/** @hime5 msch.lint-relaxations.reason */
const REASON = "reason";

/** @hime5 msch.lint-relaxations.string-content */
const STRING_CONTENT = "string_content";

/** @hime5 msch.lint-relaxations.attribute-marks */
const ATTRIBUTE_MARK = { outer: "#", inner: "!", open: "[" } as const;

/** @hime5 msch.lint-relaxations.separator */
const SEPARATOR = ",";

/** @hime5 msch.lint-relaxations.bracket */
const BRACKET = 1;

/** @hime5 msch.lint-relaxations.condition */
const CONDITION = 1;

/** @hime5 msch.lint-relaxations.count-start */
const COUNT_START = 1;

/** @hime5 msch.lint-relaxations.raw-prefix */
const RAW_PREFIX = "r#";

/** @hime5 msch.lint-relaxations.comments */
const COMMENTS: readonly string[] = ["line_comment", "block_comment"];

const childrenOf = (node: SyntaxNode): readonly SyntaxNode[] =>
  pipe(
    node.children,
    Arr.flatMap((child) => Option.toArray(Option.fromNullishOr(child))),
    Arr.filter((child) => !Arr.contains(COMMENTS, child.type)),
  );

const insideBrackets = (tokens: SyntaxNode): readonly SyntaxNode[] =>
  pipe(childrenOf(tokens), Arr.drop(BRACKET), Arr.dropRight(BRACKET));

const argumentsOf = (tokens: SyntaxNode): readonly (readonly SyntaxNode[])[] =>
  Arr.reduce(
    insideBrackets(tokens),
    [[]] as readonly (readonly SyntaxNode[])[],
    (groups, token) => {
      if (token.type === SEPARATOR) {
        return [...groups, []];
      }
      const open = pipe(
        Arr.last(groups),
        Option.getOrElse((): readonly SyntaxNode[] => []),
      );
      return [...Arr.dropRight(groups, BRACKET), [...open, token]];
    },
  );

const nameOf = ({ text }: SyntaxNode): string => {
  if (Str.startsWith(RAW_PREFIX)(text)) {
    return Str.slice(RAW_PREFIX.length)(text);
  }
  return text;
};

const isReason = (argument: readonly SyntaxNode[]): boolean =>
  Option.exists(Arr.head(argument), (name) => nameOf(name) === REASON);

const hasText = (argument: readonly SyntaxNode[]): boolean =>
  pipe(
    argument,
    Arr.flatMap(childrenOf),
    Arr.some(({ type, text }) => type === STRING_CONTENT && Str.isNonEmpty(Str.trim(text))),
  );

const termsOf = (attribute: readonly SyntaxNode[]): Pick<LintRelaxation, "lints" | "reasoned"> => {
  const given = pipe(
    attribute,
    Arr.filter((node) => node.type === TOKENS),
    Arr.flatMap(argumentsOf),
    Arr.filter(Arr.isReadonlyArrayNonEmpty),
  );
  return {
    lints: pipe(
      given,
      Arr.filter((argument) => !isReason(argument)),
      Arr.map((argument) => pipe(argument, Arr.map(nameOf), Arr.join(""))),
    ),
    reasoned: pipe(given, Arr.filter(isReason), Arr.some(hasText)),
  };
};

const relaxationsOf =
  (inner: boolean) =>
  (attribute: readonly SyntaxNode[]): readonly LintRelaxation[] =>
    pipe(
      Arr.head(attribute),
      Option.map((name): readonly LintRelaxation[] => {
        const level = nameOf(name);
        if (level === ALLOWED || level === EXPECTED) {
          return [
            {
              level,
              ...termsOf(attribute),
              inner,
              line: name.startPosition.row + COUNT_START,
              column: name.startPosition.column + COUNT_START,
            },
          ];
        }
        if (level !== CONDITIONAL) {
          return [];
        }
        return pipe(
          attribute,
          Arr.filter((node) => node.type === TOKENS),
          Arr.flatMap((tokens) => pipe(argumentsOf(tokens), Arr.drop(CONDITION))),
          Arr.flatMap(relaxationsOf(inner)),
        );
      }),
      Option.getOrElse((): readonly LintRelaxation[] => []),
    );

const siblingBefore = (node: SyntaxNode): Option.Option<SyntaxNode> =>
  Option.fromNullishOr(node.previousSibling);

const isMark =
  (mark: string) =>
  (node: SyntaxNode): boolean =>
    node.type === mark;

const isMacroAttribute = (tokens: SyntaxNode): boolean => {
  const before = siblingBefore(tokens);
  const marked = pipe(
    before,
    Option.filter(isMark(ATTRIBUTE_MARK.inner)),
    Option.flatMap(siblingBefore),
    Option.orElse(() => before),
  );
  return (
    Option.exists(Arr.head(childrenOf(tokens)), isMark(ATTRIBUTE_MARK.open)) &&
    Option.exists(marked, isMark(ATTRIBUTE_MARK.outer))
  );
};

const isInnerAttribute = (attribute: SyntaxNode): boolean =>
  Option.exists(Option.fromNullishOr(attribute.parent), isMark(INNER_ATTRIBUTE));

const isInnerMacroAttribute = (tokens: SyntaxNode): boolean =>
  Option.exists(siblingBefore(tokens), isMark(ATTRIBUTE_MARK.inner));

const nodesOf = (root: SyntaxNode, type: string): readonly SyntaxNode[] =>
  pipe(
    root.descendantsOfType(type),
    Arr.flatMap((node) => Option.toArray(Option.fromNullishOr(node))),
  );

export const lintRelaxations = (root: SyntaxNode): readonly LintRelaxation[] => [
  ...pipe(
    nodesOf(root, ATTRIBUTE),
    Arr.flatMap((attribute) => relaxationsOf(isInnerAttribute(attribute))(childrenOf(attribute))),
  ),
  ...pipe(
    nodesOf(root, TOKENS),
    Arr.filter(isMacroAttribute),
    Arr.flatMap((tokens) => relaxationsOf(isInnerMacroAttribute(tokens))(insideBrackets(tokens))),
  ),
];
