import type { readTree } from "@r_masseater/msch-workspace/tree-sitter";
import { Array as Arr, Number as Num, Option, String as Str, pipe } from "effect";

import {
  nonCommentTokens,
  nonNullChildren,
  unwrapExpressionNode,
  unwrapGoTypeConversion,
} from "./banned-native-strings.ts";

type SyntaxNode = Parameters<Parameters<typeof readTree>[0]["read"]>[0];

/** @hime5 msch.banned-native-slices.start */
const START = 0;

/** @hime5 msch.banned-native-slices.octal-mark-width */
const OCTAL_MARK_WIDTH = 1;

/** @hime5 msch.banned-native-slices.alone */
const ALONE = 1;

/** @hime5 msch.banned-native-slices.past-inclusive-end */
const PAST_INCLUSIVE_END = 1;

/** @hime5 msch.banned-native-slices.step */
const STEP = 1;

/** @hime5 msch.banned-native-slices.double-width */
const DOUBLE_WIDTH = 2;

/** @hime5 msch.banned-native-slices.binary-radix */
const BINARY_RADIX = 2;

/** @hime5 msch.banned-native-slices.octal-radix */
const OCTAL_RADIX = 8;

/** @hime5 msch.banned-native-slices.decimal-radix */
const DECIMAL_RADIX = 10;

/** @hime5 msch.banned-native-slices.hex-radix */
const HEX_RADIX = 16;

/** @hime5 msch.banned-native-slices.digits */
const HEX_DIGITS = "0123456789abcdef";

/** @hime5 msch.banned-native-slices.base-prefixes */
const BASE_PREFIXES: readonly (readonly [string, number])[] = [
  ["0x", HEX_RADIX],
  ["0o", OCTAL_RADIX],
  ["0b", BINARY_RADIX],
];

/** @hime5 msch.banned-native-slices.int-node-types */
const INT_LITERAL_NODE_TYPES = new Set(["int_literal", "integer_literal"]);

/** @hime5 msch.banned-native-slices.int-suffixes */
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
  "Ul",
  "uL",
  "Lu",
  "lU",
  "U",
  "u",
  "L",
  "l",
];

/** @hime5 msch.banned-native-slices.endpoint */
export type SliceEndpoint =
  | { readonly kind: "from-start"; readonly offset: number }
  | { readonly kind: "from-end"; readonly offset: number };

/** @hime5 msch.banned-native-slices.bounds */
export interface SliceBounds {
  readonly start: SliceEndpoint;
  readonly end: Option.Option<SliceEndpoint>;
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

const radixPartsOf = (
  cleaned: string,
  goOctal: boolean,
): { readonly body: string; readonly radix: number } => {
  const lowered = Str.toLowerCase(cleaned);
  return Option.match(
    pipe(
      BASE_PREFIXES,
      Arr.findFirst(([prefix]) => Str.startsWith(prefix)(lowered)),
    ),
    {
      onNone: () => {
        if (goOctal && lowered.length > OCTAL_MARK_WIDTH && Str.startsWith("0")(lowered)) {
          return { body: Str.slice(OCTAL_MARK_WIDTH)(lowered), radix: OCTAL_RADIX };
        }
        return { body: lowered, radix: DECIMAL_RADIX };
      },
      onSome: ([prefix, radix]) => ({ body: Str.slice(prefix.length)(lowered), radix }),
    },
  );
};

const isValidDigits = (body: string, radix: number): boolean => {
  if (body.length === START) {
    return false;
  }
  for (const char of body) {
    const valid = Option.exists(Str.indexOf(char)(HEX_DIGITS), (digit) => digit < radix);
    if (!valid) {
      return false;
    }
  }
  return true;
};

const parseIntLiteral = (text: string, goOctal: boolean): Option.Option<number> => {
  const cleaned = stripIntSuffix(Str.replaceAll("_", "")(Str.trim(text)));
  const { body, radix } = radixPartsOf(cleaned, goOctal);
  if (!isValidDigits(body, radix)) {
    return Option.none();
  }
  const parsed = Number.parseInt(body, radix);
  if (Number.isSafeInteger(parsed) && parsed >= START) {
    return Option.some(parsed);
  }
  return Option.none();
};

/** @hime5 msch.banned-native-slices.go-int-conversion-types */
const GO_INT_CONVERSION_TYPES = new Set([
  "int",
  "int8",
  "int16",
  "int32",
  "int64",
  "uint",
  "uint8",
  "uint16",
  "uint32",
  "uint64",
  "uintptr",
  "rune",
  "byte",
]);

export const nonNegativeIntOf = (node: SyntaxNode | null): Option.Option<number> => {
  if (node === null) {
    return Option.none();
  }
  if (INT_LITERAL_NODE_TYPES.has(node.type)) {
    return parseIntLiteral(node.text, node.type === "int_literal");
  }
  return unwrapGoTypeConversion(node, GO_INT_CONVERSION_TYPES).pipe(
    Option.orElse(() => unwrapExpressionNode(node)),
    Option.flatMap(nonNegativeIntOf),
  );
};

const fromStart = (offset: number): SliceEndpoint => ({ kind: "from-start", offset });

const fromEndEndpointOf = (node: SyntaxNode): Option.Option<SliceEndpoint> => {
  const tokens = nonCommentTokens(node);
  if (tokens.length !== DOUBLE_WIDTH) {
    return Option.none();
  }
  const [operator, operand] = tokens;
  if (Option.exists(Option.fromUndefinedOr(operator), (token) => token.type === "^")) {
    return pipe(
      Option.fromUndefinedOr(operand),
      Option.flatMap(nonNegativeIntOf),
      Option.map((offset): SliceEndpoint => ({ kind: "from-end", offset })),
    );
  }
  return Option.none();
};

const wrappedSliceEndpoint = (
  node: SyntaxNode,
  extraOffset: number,
  recurse: (child: SyntaxNode, offset: number) => Option.Option<SliceEndpoint>,
): Option.Option<SliceEndpoint> => {
  const unwrapped = pipe(
    unwrapExpressionNode(node),
    Option.flatMap((child) => recurse(child, extraOffset)),
  );
  if (node.type === "prefix_unary_expression" && extraOffset === START) {
    return Option.orElse(fromEndEndpointOf(node), () => unwrapped);
  }
  return unwrapped;
};

const sliceEndpointOf = (node: SyntaxNode, extraOffset: number): Option.Option<SliceEndpoint> => {
  const direct = nonNegativeIntOf(node);
  if (Option.isSome(direct)) {
    return Option.some(fromStart(direct.value + extraOffset));
  }
  return wrappedSliceEndpoint(node, extraOffset, sliceEndpointOf);
};

const rangeStartBound = (before: readonly SyntaxNode[]): Option.Option<SliceEndpoint> => {
  if (before.length === START) {
    return Option.some(fromStart(START));
  }
  if (before.length > ALONE) {
    return Option.none();
  }
  return pipe(
    Option.fromUndefinedOr(before[START]),
    Option.flatMap((node) => sliceEndpointOf(node, START)),
  );
};

const rangeEndBound = (
  after: readonly SyntaxNode[],
  inclusive: boolean,
): Option.Option<Option.Option<SliceEndpoint>> => {
  if (after.length === START) {
    return Option.some(Option.none());
  }
  if (after.length > ALONE) {
    return Option.none();
  }
  let extraOffset = START;
  if (inclusive) {
    extraOffset = PAST_INCLUSIVE_END;
  }
  return pipe(
    Option.fromUndefinedOr(after[START]),
    Option.flatMap((node) => sliceEndpointOf(node, extraOffset)),
    Option.map(Option.some),
  );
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
  const end = rangeEndBound(Arr.drop(tokens, opIndex.value + STEP), inclusive);
  return Option.zipWith(start, end, (from, to): SliceBounds => ({ start: from, end: to }));
};

const resolveEndpoint = (endpoint: SliceEndpoint, length: number): number => {
  const clamp = Num.clamp({ minimum: START, maximum: length });
  if (endpoint.kind === "from-end") {
    return clamp(length - endpoint.offset);
  }
  return clamp(endpoint.offset);
};

export const applySliceBounds = (
  items: readonly string[],
  bounds: SliceBounds,
): readonly string[] => {
  const startIndex = resolveEndpoint(bounds.start, items.length);
  const endIndex = Option.match(bounds.end, {
    onNone: () => items.length,
    onSome: (endpoint) => resolveEndpoint(endpoint, items.length),
  });
  return items.slice(startIndex, Math.max(startIndex, endIndex));
};

export const goSliceBounds = (node: SyntaxNode): Option.Option<SliceBounds> => {
  const start = Option.match(Option.fromNullishOr(node.childForFieldName("start")), {
    onNone: () => Option.some(fromStart(START)),
    onSome: (startNode) => Option.map(nonNegativeIntOf(startNode), fromStart),
  });
  const end = Option.match(Option.fromNullishOr(node.childForFieldName("end")), {
    onNone: () => Option.some(Option.none<SliceEndpoint>()),
    onSome: (endNode) =>
      Option.map(nonNegativeIntOf(endNode), (value) => Option.some(fromStart(value))),
  });
  return Option.zipWith(start, end, (from, to): SliceBounds => ({ start: from, end: to }));
};

const rustRangeToInclusiveBounds = (node: SyntaxNode): Option.Option<SliceBounds> => {
  const isBareRange = Option.exists(
    Option.fromNullishOr(node.childForFieldName("left")),
    (left) => {
      if (left.type !== "range_expression") {
        return false;
      }
      const tokens = nonCommentTokens(left);
      return (
        tokens.length === ALONE &&
        Option.exists(Option.fromUndefinedOr(tokens[START]), (token) => token.type === "..")
      );
    },
  );
  if (!isBareRange) {
    return Option.none();
  }
  return pipe(
    nonNegativeIntOf(node.childForFieldName("right")),
    Option.map((value): SliceBounds => ({
      start: fromStart(START),
      end: Option.some(fromStart(value + STEP)),
    })),
  );
};

const unwrapRangeSubscript = (node: SyntaxNode): SyntaxNode =>
  Option.match(unwrapExpressionNode(node), {
    onNone: () => node,
    onSome: unwrapRangeSubscript,
  });

export const rustSubscriptBounds = (rawSubscript: SyntaxNode): Option.Option<SliceBounds> => {
  const subscript = unwrapRangeSubscript(rawSubscript);
  if (subscript.type === "range_expression") {
    return rangeBoundsOf(subscript);
  }
  if (subscript.type === "assignment_expression") {
    return rustRangeToInclusiveBounds(subscript);
  }
  return Option.none();
};

export const csharpRangeSubscriptBounds = (subscript: SyntaxNode): Option.Option<SliceBounds> => {
  const args = nonNullChildren(subscript);
  if (args.length !== ALONE) {
    return Option.none();
  }
  return Option.fromUndefinedOr(args[START]).pipe(
    Option.filter((arg) => arg.type === "argument"),
    Option.map(unwrapRangeSubscript),
    Option.filter((range) => range.type === "range_expression"),
    Option.flatMap(rangeBoundsOf),
  );
};
