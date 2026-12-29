import { Array as Arr, Number as Num, Option, String as Str, pipe } from "effect";

/** @hime5 msch.banned-native-rust-source.start */
const START = 0;

/** @hime5 msch.banned-native-rust-source.next */
const NEXT = 1;

/** @hime5 msch.banned-native-rust-source.pair */
const PAIR = 2;

/** @hime5 msch.banned-native-rust-source.unicode-prefix-width */
const UNICODE_PREFIX_WIDTH = 3;

/** @hime5 msch.banned-native-rust-source.hex-radix */
const HEX_RADIX = 16;

/** @hime5 msch.banned-native-rust-source.max-hex-digits */
const MAX_HEX_DIGITS = 6;

/** @hime5 msch.banned-native-rust-source.max-code-point */
const MAX_CODE_POINT = 1_114_111;

/** @hime5 msch.banned-native-rust-source.surrogate-start */
const SURROGATE_START = 55_296;

/** @hime5 msch.banned-native-rust-source.surrogate-end */
const SURROGATE_END = 57_343;

/** @hime5 msch.banned-native-rust-source.scan-step */
interface ScanStep {
  readonly text: string;
  readonly nextIndex: number;
}

const charAt = (source: string, index: number): string =>
  Option.getOrElse(Str.charAt(index)(source), () => "");

const isHexDigit = (ch: string): boolean =>
  (ch >= "0" && ch <= "9") || (ch >= "a" && ch <= "f") || (ch >= "A" && ch <= "F");

const isIdentChar = (ch: string): boolean =>
  isHexDigit(ch) || (ch >= "g" && ch <= "z") || (ch >= "G" && ch <= "Z") || ch === "_";

const isValidUnicodeScalar = (digits: string): boolean => {
  if (digits.length === START || digits.length > MAX_HEX_DIGITS) {
    return false;
  }
  const code = Number.parseInt(digits, HEX_RADIX);
  if (Number.isNaN(code) || code > MAX_CODE_POINT) {
    return false;
  }
  return !Num.between(code, { minimum: SURROGATE_START, maximum: SURROGATE_END });
};

const compactUnderscoredHex = (
  inner: string,
): Option.Option<{
  readonly underscores: number;
  readonly digits: string;
}> => {
  let underscores = START;
  const digits: string[] = [];
  for (let pos = START; pos < inner.length; pos += NEXT) {
    const ch = charAt(inner, pos);
    if (ch === "_") {
      underscores += NEXT;
    } else if (isHexDigit(ch)) {
      digits.push(ch);
    } else {
      return Option.none();
    }
  }
  return Option.some({ underscores, digits: Arr.join(digits, "") });
};

export const normalizeBracedUnicodeBody = (inner: string): Option.Option<string> => {
  if (inner.length === START || !isHexDigit(charAt(inner, START))) {
    return Option.none();
  }
  return pipe(
    compactUnderscoredHex(inner),
    Option.filter(({ underscores, digits }) => underscores > START && isValidUnicodeScalar(digits)),
    Option.map(({ underscores, digits }) => `${Str.repeat(underscores)("0")}${digits}`),
  );
};

const scanUnderscoredUnicode = (source: string, index: number): Option.Option<ScanStep> => {
  if (Str.slice(index, index + UNICODE_PREFIX_WIDTH)(source) !== String.raw`\u{`) {
    return Option.none();
  }
  const bodyStart = index + UNICODE_PREFIX_WIDTH;
  const relativeClose = Str.indexOf("}")(Str.slice(bodyStart)(source));
  if (Option.isNone(relativeClose)) {
    return Option.none();
  }
  const closeAt = bodyStart + relativeClose.value;
  return Option.map(
    normalizeBracedUnicodeBody(Str.slice(bodyStart, closeAt)(source)),
    (normalized) => ({
      text: String.raw`\u{${normalized}}`,
      nextIndex: closeAt + NEXT,
    }),
  );
};

const scanLineComment = (source: string, index: number): ScanStep => {
  const relativeEnd = Str.indexOf("\n")(Str.slice(index)(source));
  const end = Option.match(relativeEnd, {
    onNone: () => source.length,
    onSome: (offset) => index + offset + NEXT,
  });
  return { text: Str.slice(index, end)(source), nextIndex: end };
};

const blockCommentDelta = (source: string, index: number): number => {
  const pair = Str.slice(index, index + PAIR)(source);
  if (pair === "/*") {
    return NEXT;
  }
  if (pair === "*/") {
    return -NEXT;
  }
  return START;
};

const scanBlockComment = (source: string, index: number): ScanStep => {
  let depth = NEXT;
  let pos = index + PAIR;
  while (pos < source.length && depth > START) {
    const delta = blockCommentDelta(source, pos);
    depth += delta;
    pos += NEXT;
    if (delta !== START) {
      pos += NEXT;
    }
  }
  return { text: Str.slice(index, pos)(source), nextIndex: pos };
};

const rawPrefixEnd = (source: string, index: number): Option.Option<number> => {
  const prev = charAt(source, index - NEXT);
  if (index > START && (isIdentChar(prev) || prev === "'")) {
    return Option.none();
  }
  const ch = charAt(source, index);
  if (ch === "r") {
    return Option.some(index + NEXT);
  }
  const pair = Str.slice(index, index + PAIR)(source);
  if (pair === "br" || pair === "cr") {
    return Option.some(index + PAIR);
  }
  return Option.none();
};

const skipHashes = (source: string, start: number): number => {
  let pos = start;
  while (charAt(source, pos) === "#") {
    pos += NEXT;
  }
  return pos;
};

const scanRawString = (source: string, index: number): Option.Option<ScanStep> => {
  const afterPrefix = rawPrefixEnd(source, index);
  if (Option.isNone(afterPrefix)) {
    return Option.none();
  }
  const pos = skipHashes(source, afterPrefix.value);
  if (charAt(source, pos) !== '"') {
    return Option.none();
  }
  const closing = `"${Str.repeat(pos - afterPrefix.value)("#")}`;
  const end = Option.match(Str.indexOf(closing)(Str.slice(pos + NEXT)(source)), {
    onNone: () => source.length,
    onSome: (offset) => pos + NEXT + offset + closing.length,
  });
  return Option.some({ text: Str.slice(index, end)(source), nextIndex: end });
};

const scanEscapedChar = (source: string, quoteAt: number): Option.Option<ScanStep> => {
  const unicode = scanUnderscoredUnicode(source, quoteAt + NEXT);
  if (Option.isSome(unicode) && charAt(source, unicode.value.nextIndex) === "'") {
    return Option.some({
      text: `'${unicode.value.text}'`,
      nextIndex: unicode.value.nextIndex + NEXT,
    });
  }
  if (
    charAt(source, quoteAt + PAIR) === '"' &&
    charAt(source, quoteAt + UNICODE_PREFIX_WIDTH) === "'"
  ) {
    return Option.some({
      text: String.raw`'\"'`,
      nextIndex: quoteAt + UNICODE_PREFIX_WIDTH + NEXT,
    });
  }
  return Option.none();
};

const scanQuotedChar = (source: string, quoteAt: number): Option.Option<ScanStep> => {
  const first = charAt(source, quoteAt + NEXT);
  if (first === "\\") {
    return scanEscapedChar(source, quoteAt);
  }
  if (first !== "'" && first !== "\n" && charAt(source, quoteAt + PAIR) === "'") {
    return Option.some({
      text: Str.slice(quoteAt, quoteAt + UNICODE_PREFIX_WIDTH)(source),
      nextIndex: quoteAt + UNICODE_PREFIX_WIDTH,
    });
  }
  return Option.none();
};

const scanCharLiteral = (source: string, index: number): Option.Option<ScanStep> => {
  if (charAt(source, index) === "'") {
    return scanQuotedChar(source, index);
  }
  return Option.none();
};

const nextStringEscapeStep = (source: string, pos: number): ScanStep =>
  Option.getOrElse(scanUnderscoredUnicode(source, pos), () => ({
    text: Str.slice(pos, pos + PAIR)(source),
    nextIndex: pos + PAIR,
  }));

const nextStringCharStep = (
  source: string,
  pos: number,
): ScanStep & { readonly closed: boolean } => {
  const ch = charAt(source, pos);
  if (ch === "\\") {
    return { ...nextStringEscapeStep(source, pos), closed: false };
  }
  if (ch === '"') {
    return { text: '"', nextIndex: pos + NEXT, closed: true };
  }
  return { text: ch, nextIndex: pos + NEXT, closed: false };
};

const scanStringLiteral = (source: string, index: number): ScanStep => {
  const parts: string[] = ['"'];
  let pos = index + NEXT;
  while (pos < source.length) {
    const { text, nextIndex, closed } = nextStringCharStep(source, pos);
    parts.push(text);
    pos = nextIndex;
    if (closed) {
      return { text: Arr.join(parts, ""), nextIndex: pos };
    }
  }
  return { text: Arr.join(parts, ""), nextIndex: pos };
};

const nextSourceStep = (source: string, index: number): ScanStep => {
  const pair = Str.slice(index, index + PAIR)(source);
  if (pair === "//") {
    return scanLineComment(source, index);
  }
  if (pair === "/*") {
    return scanBlockComment(source, index);
  }
  const ch = charAt(source, index);
  if (ch === '"') {
    return scanStringLiteral(source, index);
  }
  return Option.orElse(scanRawString(source, index), () => scanCharLiteral(source, index)).pipe(
    Option.getOrElse(() => ({ text: ch, nextIndex: index + NEXT })),
  );
};

export const normalizeRustUnicodeEscapes = (source: string): string => {
  if (!Str.includes(String.raw`\u{`)(source) || !Str.includes("_")(source)) {
    return source;
  }
  const parts: string[] = [];
  let index = START;
  while (index < source.length) {
    const { text, nextIndex } = nextSourceStep(source, index);
    parts.push(text);
    index = nextIndex;
  }
  return Arr.join(parts, "");
};
