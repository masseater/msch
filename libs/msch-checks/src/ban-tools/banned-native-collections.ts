import type { readTree } from "@r_masseater/msch-workspace/tree-sitter";
import { Array as Arr, Option, String as Str, pipe } from "effect";

import {
  PLACEHOLDER,
  directStringArg,
  nonCommentTokens,
  nonNullChildren,
  unwrapExpressionNode,
  zeroArgMethodReceiver,
} from "./banned-native-strings.ts";

type SyntaxNode = Parameters<Parameters<typeof readTree>[0]["read"]>[0];

/** @hime5 msch.banned-native-collections.start */
const START = 0;

/** @hime5 msch.banned-native-collections.next */
const NEXT = 1;

/** @hime5 msch.banned-native-collections.double-width */
const DOUBLE_WIDTH = 2;

/** @hime5 msch.banned-native-collections.decimal-radix */
const DECIMAL_RADIX = 10;

/** @hime5 msch.banned-native-collections.max-keyed-length */
const MAX_KEYED_SEQUENCE_LENGTH = 256;

/** @hime5 msch.banned-native-collections.sequence-arg-types */
const SEQUENCE_ARG_NODE_TYPES = new Set([
  "array_expression",
  "token_tree",
  "initializer_expression",
  "collection_expression",
  "element_binding_expression",
  "literal_value",
]);

/** @hime5 msch.banned-native-collections.array-creation-types */
const ARRAY_CREATION_NODE_TYPES = new Set([
  "array_creation_expression",
  "implicit_array_creation_expression",
]);

/** @hime5 msch.banned-native-collections.collection-child-fields */
const COLLECTION_CHILD_FIELDS = new Map<string, string>([["composite_literal", "body"]]);

/** @hime5 msch.banned-native-collections.zero-arg-methods */
const ZERO_ARG_COLLECTION_METHODS = new Set([
  "as_slice",
  "as_mut_slice",
  "as_ref",
  "as_mut",
  "into_iter",
  "iter",
  "iter_mut",
  "to_vec",
  "copied",
  "cloned",
  "clone",
  "deref",
  "ToArray",
  "ToList",
  "AsEnumerable",
  "AsSpan",
  "AsMemory",
  "Clone",
]);

/** @hime5 msch.banned-native-collections.int-node-types */
const INT_LITERAL_NODE_TYPES = new Set(["int_literal", "integer_literal"]);

/** @hime5 msch.banned-native-collections.int-suffixes */
const INT_TYPE_SUFFIXES = [
  "usize",
  "isize",
  "u128",
  "i128",
  "u64",
  "i64",
  "u32",
  "i32",
  "u16",
  "i16",
  "u8",
  "i8",
  "UL",
  "ul",
  "LU",
  "lu",
  "U",
  "u",
  "L",
  "l",
];

/** @hime5 msch.banned-native-collections.slice-bounds */
interface SliceBounds {
  readonly start: number;
  readonly end: Option.Option<number>;
}

const stripIntSuffix = (raw: string): string =>
  Option.match(
    pipe(
      INT_TYPE_SUFFIXES,
      Arr.findFirst((suffix) => Str.endsWith(suffix)(raw)),
    ),
    {
      onNone: () => raw,
      onSome: (suffix) => Str.slice(START, raw.length - suffix.length)(raw),
    },
  );

const isDecimalDigits = (text: string): boolean => {
  if (text.length === START) {
    return false;
  }
  for (const char of text) {
    if (char < "0" || char > "9") {
      return false;
    }
  }
  return true;
};

const parseIntLiteral = (text: string): Option.Option<number> => {
  const digits = stripIntSuffix(Str.replaceAll("_", "")(Str.trim(text)));
  if (!isDecimalDigits(digits)) {
    return Option.none();
  }
  const parsed = Number.parseInt(digits, DECIMAL_RADIX);
  if (Number.isSafeInteger(parsed) && parsed >= START) {
    return Option.some(parsed);
  }
  return Option.none();
};

const nonNegativeIntOf = (node: SyntaxNode | null): Option.Option<number> => {
  if (node === null) {
    return Option.none();
  }
  if (INT_LITERAL_NODE_TYPES.has(node.type)) {
    return parseIntLiteral(node.text);
  }
  return unwrapExpressionNode(node).pipe(Option.flatMap(nonNegativeIntOf));
};

const keyedElementIndex = (child: SyntaxNode, nextIndex: number): Option.Option<number> => {
  if (child.type === "keyed_element") {
    return nonNegativeIntOf(child.childForFieldName("key"));
  }
  return Option.some(nextIndex);
};

/** @hime5 msch.banned-native-collections.keyed-state */
interface KeyedSequenceState {
  readonly slots: ReadonlyMap<number, string>;
  readonly nextIndex: number;
  readonly length: number;
}

const insertKeyedSlot = (
  state: KeyedSequenceState,
  child: SyntaxNode,
): Option.Option<KeyedSequenceState> => {
  const slot = keyedElementIndex(child, state.nextIndex);
  if (Option.isNone(slot) || slot.value >= MAX_KEYED_SEQUENCE_LENGTH) {
    return Option.none();
  }
  const value = Option.getOrElse(directStringArg(child), () => PLACEHOLDER);
  const nextSlots = new Map([...state.slots, [slot.value, value]]);
  const nextIndex = slot.value + NEXT;
  return Option.some({ slots: nextSlots, nextIndex, length: Math.max(state.length, nextIndex) });
};

const keyedSequenceStringArgs = (
  children: readonly SyntaxNode[],
): Option.Option<readonly string[]> => {
  let state: KeyedSequenceState = { slots: new Map(), nextIndex: START, length: START };
  for (const child of children) {
    const next = insertKeyedSlot(state, child);
    if (Option.isNone(next)) {
      return Option.none();
    }
    state = next.value;
  }
  return Option.some(Arr.makeBy(state.length, (index) => state.slots.get(index) ?? ""));
};

const sequenceStringArgs = (node: SyntaxNode): Option.Option<readonly string[]> => {
  const children = nonNullChildren(node);
  if (
    pipe(
      children,
      Arr.some((child) => child.type === "keyed_element"),
    )
  ) {
    return keyedSequenceStringArgs(children);
  }
  return Option.some(
    pipe(
      children,
      Arr.map((child) => Option.getOrElse(directStringArg(child), () => PLACEHOLDER)),
    ),
  );
};

const rangeEndBound = (
  after: readonly SyntaxNode[],
  inclusive: boolean,
): Option.Option<Option.Option<number>> => {
  if (after.length === START) {
    return Option.some(Option.none());
  }
  if (after.length > NEXT) {
    return Option.none();
  }
  return pipe(
    Option.fromUndefinedOr(after[START]),
    Option.flatMap(nonNegativeIntOf),
    Option.map((value) => {
      if (inclusive) {
        return Option.some(value + NEXT);
      }
      return Option.some(value);
    }),
  );
};

const rangeStartBound = (before: readonly SyntaxNode[]): Option.Option<number> => {
  if (before.length === START) {
    return Option.some(START);
  }
  if (before.length > NEXT) {
    return Option.none();
  }
  return pipe(Option.fromUndefinedOr(before[START]), Option.flatMap(nonNegativeIntOf));
};

const rangeBoundsOf = (rangeNode: SyntaxNode): Option.Option<SliceBounds> => {
  const tokens = nonCommentTokens(rangeNode);
  const opIndex = pipe(
    tokens,
    Arr.findFirstIndex(({ type }) => type === ".." || type === "..="),
  );
  if (Option.isNone(opIndex)) {
    return Option.none();
  }
  const inclusive = Option.exists(
    Option.fromUndefinedOr(tokens[opIndex.value]),
    (op) => op.type === "..=",
  );
  const start = rangeStartBound(Arr.take(tokens, opIndex.value));
  const end = rangeEndBound(Arr.drop(tokens, opIndex.value + NEXT), inclusive);
  return Option.zipWith(start, end, (from, to): SliceBounds => ({ start: from, end: to }));
};

const applySliceBounds = (items: readonly string[], bounds: SliceBounds): readonly string[] =>
  Option.match(bounds.end, {
    onNone: () => Arr.drop(items, bounds.start),
    onSome: (end) => items.slice(bounds.start, end),
  });

const goSliceBounds = (node: SyntaxNode): Option.Option<SliceBounds> => {
  const start = Option.match(Option.fromNullishOr(node.childForFieldName("start")), {
    onNone: () => Option.some(START),
    onSome: nonNegativeIntOf,
  });
  const end = Option.match(Option.fromNullishOr(node.childForFieldName("end")), {
    onNone: () => Option.some(Option.none<number>()),
    onSome: (endNode) => Option.map(nonNegativeIntOf(endNode), Option.some),
  });
  return Option.zipWith(start, end, (from, to): SliceBounds => ({ start: from, end: to }));
};

const sliceResolved = (
  target: Option.Option<SyntaxNode>,
  bounds: Option.Option<SliceBounds>,
  resolve: (node: SyntaxNode | null) => Option.Option<readonly string[]>,
): Option.Option<readonly string[]> =>
  pipe(
    target,
    Option.flatMap((operand) =>
      pipe(
        bounds,
        Option.flatMap((range) =>
          pipe(
            resolve(operand),
            Option.map((items) => applySliceBounds(items, range)),
          ),
        ),
      ),
    ),
  );

const rustIndexArgs = (
  node: SyntaxNode,
  resolve: (node: SyntaxNode | null) => Option.Option<readonly string[]>,
): Option.Option<readonly string[]> => {
  const children = nonNullChildren(node);
  if (children.length !== DOUBLE_WIDTH) {
    return Option.none();
  }
  const [target, subscript] = children;
  return Option.fromUndefinedOr(subscript).pipe(
    Option.filter((sub) => sub.type === "range_expression"),
    Option.flatMap((sub) =>
      sliceResolved(Option.fromUndefinedOr(target), rangeBoundsOf(sub), resolve),
    ),
  );
};

const csharpRangeSubscript = (subscript: SyntaxNode): Option.Option<SyntaxNode> => {
  const args = nonNullChildren(subscript);
  if (args.length !== NEXT) {
    return Option.none();
  }
  return Option.fromUndefinedOr(args[START]).pipe(
    Option.filter((arg) => arg.type === "argument"),
    Option.map(nonNullChildren),
    Option.filter((inner) => inner.length === NEXT),
    Option.flatMap(Arr.head),
    Option.filter((range) => range.type === "range_expression"),
  );
};

const csharpElementAccessArgs = (
  node: SyntaxNode,
  resolve: (node: SyntaxNode | null) => Option.Option<readonly string[]>,
): Option.Option<readonly string[]> => {
  const target = Option.fromNullishOr(node.childForFieldName("expression"));
  const bounds = Option.fromNullishOr(node.childForFieldName("subscript")).pipe(
    Option.flatMap(csharpRangeSubscript),
    Option.flatMap(rangeBoundsOf),
  );
  return sliceResolved(target, bounds, resolve);
};

const macroCollectionArgs = (node: SyntaxNode): Option.Option<SyntaxNode> =>
  Option.orElse(Option.fromNullishOr(node.childForFieldName("arguments")), () =>
    pipe(
      nonNullChildren(node),
      Arr.findFirst(({ type }) => type === "token_tree"),
    ),
  );

const collectionFieldChild = (node: SyntaxNode): Option.Option<SyntaxNode> =>
  Option.fromUndefinedOr(COLLECTION_CHILD_FIELDS.get(node.type)).pipe(
    Option.flatMap((field) =>
      Option.fromNullishOr(node.childForFieldName(field)).pipe(
        Option.orElse(() => Arr.head(nonNullChildren(node))),
      ),
    ),
  );

const arrayCreationInitializer = (node: SyntaxNode): Option.Option<SyntaxNode> => {
  if (!ARRAY_CREATION_NODE_TYPES.has(node.type)) {
    return Option.none();
  }
  return pipe(
    nonNullChildren(node),
    Arr.findFirst(({ type }) => type === "initializer_expression"),
  );
};

const unwrappedCollectionTarget = (node: SyntaxNode): Option.Option<SyntaxNode> =>
  collectionFieldChild(node).pipe(
    Option.orElse(() => zeroArgMethodReceiver(node, ZERO_ARG_COLLECTION_METHODS)),
    Option.orElse(() => {
      if (node.type === "macro_invocation") {
        return macroCollectionArgs(node);
      }
      return arrayCreationInitializer(node);
    }),
    Option.orElse(() => unwrapExpressionNode(node)),
  );

/** @hime5 msch.banned-native-collections.slice-node-types */
const SLICE_NODE_TYPES = new Set([
  "slice_expression",
  "index_expression",
  "element_access_expression",
]);

const slicedCollectionArgs = (
  node: SyntaxNode,
  resolve: (target: SyntaxNode | null) => Option.Option<readonly string[]>,
): Option.Option<readonly string[]> => {
  if (node.type === "slice_expression") {
    return sliceResolved(
      Option.fromNullishOr(node.childForFieldName("operand")),
      goSliceBounds(node),
      resolve,
    );
  }
  if (node.type === "index_expression") {
    return rustIndexArgs(node, resolve);
  }
  return csharpElementAccessArgs(node, resolve);
};

export const collectionStringArgs = (node: SyntaxNode | null): Option.Option<readonly string[]> => {
  if (node === null) {
    return Option.none();
  }
  if (SLICE_NODE_TYPES.has(node.type)) {
    return slicedCollectionArgs(node, collectionStringArgs);
  }
  if (SEQUENCE_ARG_NODE_TYPES.has(node.type)) {
    return sequenceStringArgs(node);
  }
  return unwrappedCollectionTarget(node).pipe(Option.flatMap(collectionStringArgs));
};
