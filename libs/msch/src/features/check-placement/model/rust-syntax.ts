import { Array as Arr, Option, pipe } from "effect";

import type { SyntaxNode } from "#/shared/lib/tree-sitter.ts";

/** A top-level Rust item with its kind, optional name, inline body, visibility and position. */
export interface RustItem {
  readonly kind: string;
  readonly name: Option.Option<string>;
  readonly inline: boolean;
  readonly visible: boolean;
  readonly line: number;
  readonly column: number;
}

/** Top-level items of a Rust file and whether it installs a global allocator. */
export interface RustFile {
  readonly items: readonly RustItem[];
  readonly replacesAllocator: boolean;
}

/**
 * Syntax node kinds skipped when listing top-level items, namely comments.
 * @hime5 msch.rust-syntax.ignored-items
 */
const IGNORED_ITEMS: readonly string[] = ["line_comment", "block_comment"];

/**
 * Offset converting tree-sitter's zero-based rows and columns to one-based positions.
 * @hime5 msch.rust-syntax.next
 */
const NEXT = 1;

/**
 * Attribute name that marks a static as the program's global allocator.
 * @hime5 msch.rust-syntax.allocator
 */
const ALLOCATOR = "global_allocator";

/** Returns a node's child under a grammar field, if present. */
const field = (node: SyntaxNode, name: string): Option.Option<SyntaxNode> =>
  Option.fromNullishOr(node.childForFieldName(name));

/** Lists a node's named children without null entries. */
const namedChildren = (node: SyntaxNode): readonly SyntaxNode[] =>
  pipe(
    node.namedChildren,
    Arr.flatMap((child) => Option.toArray(Option.fromNullishOr(child))),
  );

/** Describes one top-level syntax node as an item with its position and visibility. */
const itemOf = (node: SyntaxNode): RustItem => ({
  kind: node.type,
  name: Option.map(field(node, "name"), (name) => name.text),
  inline: Option.isSome(field(node, "body")),
  visible: Arr.some(namedChildren(node), (child) => child.type === "visibility_modifier"),
  line: node.startPosition.row + NEXT,
  column: node.startPosition.column + NEXT,
});

/** Tells whether any attribute in the file declares a global allocator. */
const replacesAllocator = (root: SyntaxNode): boolean =>
  pipe(
    root.descendantsOfType("attribute"),
    Arr.flatMap((node) => Option.toArray(Option.fromNullishOr(node))),
    Arr.some((attribute) =>
      Option.exists(Arr.head(namedChildren(attribute)), (name) => name.text === ALLOCATOR),
    ),
  );

/** Summarizes a parsed Rust file for placement checks. */
export const readRustFile = (root: SyntaxNode): RustFile => ({
  items: pipe(
    namedChildren(root),
    Arr.filter((node) => !Arr.contains(IGNORED_ITEMS, node.type)),
    Arr.map(itemOf),
  ),
  replacesAllocator: replacesAllocator(root),
});
