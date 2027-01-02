import { Array as Arr, Option, String as Str, pipe } from "effect";

import type { readTree } from "#/tree-sitter/index.ts";

type SyntaxNode = Parameters<Parameters<typeof readTree>[0]["read"]>[0];

/** @hime5 msch.lint-relaxations.relaxation */
export interface LintRelaxation {
  readonly level: string;
  readonly line: number;
  readonly column: number;
}

/** @hime5 msch.lint-relaxations.relaxing-levels */
const RELAXING_LEVELS: readonly string[] = ["allow", "expect"];

/** @hime5 msch.lint-relaxations.conditional */
const CONDITIONAL = "cfg_attr";

/** @hime5 msch.lint-relaxations.tokens */
const TOKENS = "token_tree";

/** @hime5 msch.lint-relaxations.attribute */
const ATTRIBUTE = "attribute";

/** @hime5 msch.lint-relaxations.attribute-marks */
const ATTRIBUTE_MARK = { outer: "#", inner: "!", open: "[" } as const;

/** @hime5 msch.lint-relaxations.separator */
const SEPARATOR = ",";

/** @hime5 msch.lint-relaxations.bracket */
const BRACKET = 1;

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

const attributesOf = (tokens: SyntaxNode): readonly (readonly SyntaxNode[])[] =>
  pipe(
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
    ),
    Arr.drop(BRACKET),
  );

const nameOf = ({ text }: SyntaxNode): string => {
  if (Str.startsWith(RAW_PREFIX)(text)) {
    return Str.slice(RAW_PREFIX.length)(text);
  }
  return text;
};

const relaxationsOf = (attribute: readonly SyntaxNode[]): readonly LintRelaxation[] =>
  pipe(
    Arr.head(attribute),
    Option.map((name): readonly LintRelaxation[] => {
      const level = nameOf(name);
      if (Arr.contains(RELAXING_LEVELS, level)) {
        return [
          {
            level,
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
        Arr.flatMap(attributesOf),
        Arr.flatMap(relaxationsOf),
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

const nodesOf = (root: SyntaxNode, type: string): readonly SyntaxNode[] =>
  pipe(
    root.descendantsOfType(type),
    Arr.flatMap((node) => Option.toArray(Option.fromNullishOr(node))),
  );

export const lintRelaxations = (root: SyntaxNode): readonly LintRelaxation[] => [
  ...pipe(nodesOf(root, ATTRIBUTE), Arr.map(childrenOf), Arr.flatMap(relaxationsOf)),
  ...pipe(
    nodesOf(root, TOKENS),
    Arr.filter(isMacroAttribute),
    Arr.map(insideBrackets),
    Arr.flatMap(relaxationsOf),
  ),
];
