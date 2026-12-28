import type { readTree } from "@r_masseater/msch-workspace/tree-sitter";
import { Array as Arr, Option, pipe } from "effect";

import {
  applySliceBounds,
  csharpRangeSubscriptBounds,
  goSliceBounds,
  nonNegativeIntOf,
  rustSubscriptBounds,
} from "./banned-native-slices.ts";
import type { SliceBounds } from "./banned-native-slices.ts";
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

/** @hime5 msch.banned-native-collections.max-keyed-length */
const MAX_KEYED_SEQUENCE_LENGTH = 256;

/** @hime5 msch.banned-native-collections.sequence-arg-types */
const SEQUENCE_ARG_NODE_TYPES = new Set([
  "array_expression",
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
  "collect",
  "deref",
  "ToArray",
  "ToList",
  "AsEnumerable",
  "AsSpan",
  "AsMemory",
  "AsReadOnly",
  "Clone",
]);

/** @hime5 msch.banned-native-collections.keyed-state */
interface KeyedSequenceState {
  readonly slots: ReadonlyMap<number, string>;
  readonly nextIndex: number;
  readonly length: number;
}

const keyedElementIndex = (child: SyntaxNode, nextIndex: number): Option.Option<number> => {
  if (child.type === "keyed_element") {
    return nonNegativeIntOf(child.childForFieldName("key"));
  }
  return Option.some(nextIndex);
};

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

const unwrapSequenceElement = (node: SyntaxNode): SyntaxNode => {
  if (node.type === "argument" || node.type === "collection_element") {
    return Option.getOrElse(
      Arr.findLast(nonNullChildren(node), (child) => child.type !== "name_colon"),
      () => node,
    );
  }
  return node;
};

const spreadTargetOf = (child: SyntaxNode): Option.Option<SyntaxNode> => {
  const inner = unwrapSequenceElement(child);
  if (inner.type !== "range_expression" && inner.type !== "spread_element") {
    return Option.none();
  }
  const tokens = nonCommentTokens(inner);
  if (tokens.length !== DOUBLE_WIDTH) {
    return Option.none();
  }
  const [operator, target] = tokens;
  if (Option.exists(Option.fromUndefinedOr(operator), (token) => token.type === "..")) {
    return Option.fromUndefinedOr(target);
  }
  return Option.none();
};

const sequenceElementStrings = (
  child: SyntaxNode,
  resolve: (target: SyntaxNode | null) => Option.Option<readonly string[]>,
): readonly string[] =>
  Option.match(spreadTargetOf(child), {
    onNone: () => [Option.getOrElse(directStringArg(child), () => PLACEHOLDER)],
    onSome: (target) => Option.getOrElse(resolve(target), () => [PLACEHOLDER]),
  });

const repeatSequenceStringArgs = (
  node: SyntaxNode,
  lengthNode: SyntaxNode,
): Option.Option<readonly string[]> => {
  const count = nonNegativeIntOf(lengthNode);
  if (Option.isNone(count) || count.value > MAX_KEYED_SEQUENCE_LENGTH) {
    return Option.none();
  }
  if (count.value === START) {
    return Option.some([]);
  }
  const item = pipe(
    Arr.head(nonNullChildren(node)),
    Option.flatMap(directStringArg),
    Option.getOrElse(() => PLACEHOLDER),
  );
  return Option.some(Arr.makeBy(count.value, () => item));
};

const sequenceStringArgs = (
  node: SyntaxNode,
  resolve: (target: SyntaxNode | null) => Option.Option<readonly string[]>,
): Option.Option<readonly string[]> => {
  if (node.type === "array_expression") {
    const repeatLength = Option.fromNullishOr(node.childForFieldName("length"));
    if (Option.isSome(repeatLength)) {
      return repeatSequenceStringArgs(node, repeatLength.value);
    }
  }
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
      Arr.flatMap((child) => sequenceElementStrings(child, resolve)),
    ),
  );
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
  return sliceResolved(
    Option.fromUndefinedOr(target),
    pipe(Option.fromUndefinedOr(subscript), Option.flatMap(rustSubscriptBounds)),
    resolve,
  );
};

const csharpElementAccessArgs = (
  node: SyntaxNode,
  resolve: (node: SyntaxNode | null) => Option.Option<readonly string[]>,
): Option.Option<readonly string[]> => {
  const target = Option.fromNullishOr(node.childForFieldName("expression"));
  const bounds = pipe(
    Option.fromNullishOr(node.childForFieldName("subscript")),
    Option.flatMap(csharpRangeSubscriptBounds),
  );
  return sliceResolved(target, bounds, resolve);
};

const collectionFieldChild = (node: SyntaxNode): Option.Option<SyntaxNode> =>
  Option.fromUndefinedOr(COLLECTION_CHILD_FIELDS.get(node.type)).pipe(
    Option.flatMap((field) =>
      Option.fromNullishOr(node.childForFieldName(field)).pipe(
        Option.orElse(() => Arr.head(nonNullChildren(node))),
      ),
    ),
  );

const isCollectionInitializer = (init: SyntaxNode): boolean =>
  pipe(
    nonNullChildren(init),
    Arr.every((child) => child.type !== "assignment_expression"),
  );

const arrayCreationInitializer = (node: SyntaxNode): Option.Option<SyntaxNode> => {
  if (
    node.type === "object_creation_expression" ||
    node.type === "implicit_object_creation_expression"
  ) {
    return pipe(
      nonNullChildren(node),
      Arr.findFirst(({ type }) => type === "initializer_expression"),
      Option.filter(isCollectionInitializer),
    );
  }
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
    Option.orElse(() => arrayCreationInitializer(node)),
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

/** @hime5 msch.banned-native-collections.macro-resolver */
export type MacroCollectionResolver = (node: SyntaxNode) => Option.Option<readonly string[]>;

export const collectionStringArgs = (
  node: SyntaxNode | null,
  resolveMacro?: MacroCollectionResolver,
): Option.Option<readonly string[]> => {
  if (node === null) {
    return Option.none();
  }
  const resolve = (target: SyntaxNode | null): Option.Option<readonly string[]> =>
    collectionStringArgs(target, resolveMacro);
  if (node.type === "macro_invocation") {
    return pipe(
      Option.fromUndefinedOr(resolveMacro),
      Option.flatMap((readMacro) => readMacro(node)),
    );
  }
  if (SLICE_NODE_TYPES.has(node.type)) {
    return slicedCollectionArgs(node, resolve);
  }
  if (SEQUENCE_ARG_NODE_TYPES.has(node.type)) {
    return sequenceStringArgs(node, resolve);
  }
  return unwrappedCollectionTarget(node).pipe(Option.flatMap(resolve));
};
