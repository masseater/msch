import type { AST } from "@eslint-community/regexpp";
import { Array as Arr, Option, Predicate, String as Str, pipe } from "effect";

import { expandElements, singleSequenceOf } from "./regex-pattern-expand.ts";

/** @hime5 msch.boilerplate-regex-matchers.zero */
const ZERO = 0;

/** @hime5 msch.boilerplate-regex-matchers.one */
const ONE = 1;

/** @hime5 msch.boilerplate-regex-matchers.two */
const TWO = 2;

/** @hime5 msch.boilerplate-regex-matchers.max-expansion */
const MAX_EXPANSION = 32;

/** @hime5 msch.boilerplate-regex-matchers.known-extensions */
const KNOWN_EXTENSIONS: readonly string[] = [
  "astro",
  "bash",
  "cjs",
  "css",
  "cts",
  "gif",
  "htm",
  "html",
  "jpeg",
  "jpg",
  "js",
  "json",
  "jsonc",
  "jsx",
  "less",
  "lock",
  "map",
  "md",
  "mdx",
  "mjs",
  "mts",
  "pdf",
  "png",
  "py",
  "rs",
  "sass",
  "scss",
  "sh",
  "sql",
  "svelte",
  "svg",
  "toml",
  "ts",
  "tsx",
  "txt",
  "vue",
  "wasm",
  "webp",
  "xml",
  "yaml",
  "yml",
  "zsh",
];

/** @hime5 msch.boilerplate-regex-matchers.known-url-schemes */
const KNOWN_URL_SCHEMES: readonly string[] = [
  "file",
  "ftp",
  "ftps",
  "git",
  "http",
  "https",
  "ssh",
  "ws",
  "wss",
];

/** @hime5 msch.boilerplate-regex-matchers.known-colon-schemes */
const KNOWN_COLON_SCHEMES: readonly string[] = [
  "blob",
  "data",
  "file",
  "http",
  "https",
  "javascript",
  "mailto",
  "tel",
];

const isLiteralChar = (node: AST.Element | undefined, value: string): boolean =>
  Predicate.isNotUndefined(node) &&
  node.type === "Character" &&
  String.fromCodePoint(node.value) === value;

const isStartAnchor = (node: AST.Element): boolean =>
  node.type === "Assertion" && node.kind === "start";

const isEndAnchor = (node: AST.Element): boolean =>
  node.type === "Assertion" && node.kind === "end";

const isSchemeTokenNode = (node: AST.Element): boolean => {
  if (node.type === "CharacterClass" || node.type === "ExpressionCharacterClass") {
    return !node.negate;
  }
  if (node.type === "Quantifier") {
    return isSchemeTokenNode(node.element);
  }
  if (node.type === "Group" || node.type === "CapturingGroup") {
    return pipe(
      node.alternatives,
      Arr.every((alternative) => pipe(alternative.elements, Arr.every(isSchemeTokenNode))),
    );
  }
  return false;
};

const matchesKnownSchemes = (
  expanded: Option.Option<readonly string[]>,
  schemes: readonly string[],
): boolean =>
  Option.isSome(expanded) &&
  expanded.value.length > ZERO &&
  pipe(
    expanded.value,
    Arr.every((scheme) => Arr.contains(schemes, Str.toLowerCase(scheme))),
  );

const isSchemeListMatch = (schemeItems: readonly AST.Element[], hasSlashes: boolean): boolean => {
  const expanded = expandElements(schemeItems, MAX_EXPANSION);
  if (hasSlashes) {
    if (Option.isSome(expanded)) {
      return matchesKnownSchemes(expanded, KNOWN_URL_SCHEMES);
    }
    return pipe(schemeItems, Arr.every(isSchemeTokenNode));
  }
  return matchesKnownSchemes(expanded, KNOWN_COLON_SCHEMES);
};

const schemeSequenceMatches = (items: readonly AST.Element[]): boolean => {
  if (!Option.exists(Arr.head(items), isStartAnchor)) {
    return false;
  }
  const rest = Arr.drop(items, ONE);
  const colonIndex = Arr.findFirstIndex(rest, (item) => isLiteralChar(item, ":"));
  if (Option.isNone(colonIndex) || colonIndex.value === ZERO) {
    return false;
  }
  const hasSlashes =
    isLiteralChar(rest[colonIndex.value + ONE], "/") &&
    isLiteralChar(rest[colonIndex.value + TWO], "/");
  return isSchemeListMatch(Arr.take(rest, colonIndex.value), hasSlashes);
};

export const isUrlSchemePattern = (pattern: AST.Pattern): boolean =>
  Option.exists(singleSequenceOf(pattern), schemeSequenceMatches);

const isKnownExtension = (value: string): boolean => {
  const lower = Str.toLowerCase(value);
  if (Arr.contains(KNOWN_EXTENSIONS, lower)) {
    return true;
  }
  const parts = Str.split(lower, ".");
  const last = Arr.last(parts);
  return parts.length > ONE && Option.isSome(last) && Arr.contains(KNOWN_EXTENSIONS, last.value);
};

const isExtensionChar = (ch: string): boolean =>
  (ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z") || (ch >= "0" && ch <= "9") || ch === ".";

const isExtensionLike = (value: string): boolean =>
  value.length > ZERO && pipe(Str.split(value, ""), Arr.every(isExtensionChar));

const isEndAnchored = (items: readonly AST.Element[]): boolean => {
  const first = Arr.head(items);
  const last = Arr.last(items);
  return (
    Option.isSome(first) &&
    Option.isSome(last) &&
    !isStartAnchor(first.value) &&
    isEndAnchor(last.value)
  );
};

const extractExtensionItems = (pattern: AST.Pattern): Option.Option<readonly AST.Element[]> =>
  pipe(
    singleSequenceOf(pattern),
    Option.filter(isEndAnchored),
    Option.flatMap((items) => {
      const body = Arr.dropRight(items, ONE);
      const dot = Arr.head(body);
      if (Option.isNone(dot) || !isLiteralChar(dot.value, ".")) {
        return Option.none();
      }
      return Option.some(Arr.drop(body, ONE));
    }),
  );

export const isPathExtensionPattern = (pattern: AST.Pattern, flags: string): boolean => {
  if (Str.includes("m")(flags)) {
    return false;
  }
  const extItems = extractExtensionItems(pattern);
  if (Option.isNone(extItems) || extItems.value.length === ZERO) {
    return false;
  }
  const expanded = expandElements(extItems.value, MAX_EXPANSION);
  return (
    Option.isSome(expanded) &&
    expanded.value.length > ZERO &&
    pipe(expanded.value, Arr.every(isExtensionLike)) &&
    pipe(expanded.value, Arr.some(isKnownExtension))
  );
};
