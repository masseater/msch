import { Array as Arr, Option, pipe } from "effect";

import { namedChildrenOf } from "#/tree-sitter/index.ts";
import type { readTree } from "#/tree-sitter/index.ts";

import { lintRelaxations } from "./lint-relaxations.ts";
import type { LintRelaxation } from "./lint-relaxations.ts";

type SyntaxNode = Parameters<Parameters<typeof readTree>[0]["read"]>[0];

/** @hime5 msch.rust-syntax.rust-item */
export interface RustItem {
  readonly kind: string;
  readonly name: Option.Option<string>;
  readonly inline: boolean;
  readonly visible: boolean;
  readonly line: number;
  readonly column: number;
}

/** @hime5 msch.rust-syntax.rust-file */
export interface RustFile {
  readonly items: readonly RustItem[];
  readonly replacesAllocator: boolean;
  readonly relaxations: readonly LintRelaxation[];
}

/** @hime5 msch.rust-syntax.ignored-items */
const IGNORED_ITEMS: readonly string[] = ["line_comment", "block_comment"];

/** @hime5 msch.rust-syntax.count-start */
const COUNT_START = 1;

/** @hime5 msch.rust-syntax.allocator */
const ALLOCATOR = "global_allocator";

const field = (node: SyntaxNode, name: string): Option.Option<SyntaxNode> =>
  Option.fromNullishOr(node.childForFieldName(name));

const itemOf = (node: SyntaxNode): RustItem => ({
  kind: node.type,
  name: Option.map(field(node, "name"), (name) => name.text),
  inline: Option.isSome(field(node, "body")),
  visible: Arr.some(namedChildrenOf(node), (child) => child.type === "visibility_modifier"),
  line: node.startPosition.row + COUNT_START,
  column: node.startPosition.column + COUNT_START,
});

const replacesAllocator = (root: SyntaxNode): boolean =>
  pipe(
    root.descendantsOfType("attribute"),
    Arr.flatMap((node) => Option.toArray(Option.fromNullishOr(node))),
    Arr.some((attribute) =>
      Option.exists(Arr.head(namedChildrenOf(attribute)), (name) => name.text === ALLOCATOR),
    ),
  );

export const readRustFile = (root: SyntaxNode): RustFile => ({
  items: pipe(
    namedChildrenOf(root),
    Arr.filter((node) => !Arr.contains(IGNORED_ITEMS, node.type)),
    Arr.map(itemOf),
  ),
  replacesAllocator: replacesAllocator(root),
  relaxations: lintRelaxations(root),
});
