import { isTestFile } from "@r_masseater/quinvaro";
import { Array as Arr, Option, String as Str, pipe } from "effect";
import { normalize } from "pathe";

/** @hime5 msch.oracle-rules.path-kind.zero */
const ZERO = 0;

/** @hime5 msch.oracle-rules.path-kind.one */
const ONE = 1;

/** @hime5 msch.oracle-rules.path-kind.test-suffixes */
const TEST_FILE_SUFFIXES: readonly string[] = [
  ".test.ts",
  ".test.tsx",
  ".boundary.test.ts",
  ".boundary.test.tsx",
];

/** @hime5 msch.oracle-rules.path-kind.test-specifier-suffixes */
const TEST_SPECIFIER_SUFFIXES: readonly string[] = [
  ".test",
  ".test.ts",
  ".test.tsx",
  ".test.mts",
  ".test.cts",
  ".test.js",
  ".test.jsx",
  ".test.mjs",
  ".test.cjs",
  ".boundary.test",
  ".boundary.test.ts",
  ".boundary.test.tsx",
  ".boundary.test.mts",
  ".boundary.test.cts",
  ".boundary.test.js",
  ".boundary.test.jsx",
  ".boundary.test.mjs",
  ".boundary.test.cjs",
];

/** @hime5 msch.oracle-rules.path-kind.foundation-exact */
const FOUNDATION_EXACT: readonly string[] = ["effect", "fast-check", "@tanstack/oracles"];

/** @hime5 msch.oracle-rules.path-kind.foundation-prefixes */
const FOUNDATION_PREFIXES: readonly string[] = ["effect/", "fast-check/", "@tanstack/oracles/"];

/** @hime5 msch.oracle-rules.path-kind.src-prefix */
const SRC_PREFIX = "src/";

/** @hime5 msch.oracle-rules.path-kind.hash-delimiter */
const HASH = "#";

/** @hime5 msch.oracle-rules.path-kind.query-delimiter */
const QUERY = "?";

/** @hime5 msch.oracle-rules.path-kind.dot-dot */
const DOT_DOT = "..";

/** @hime5 msch.oracle-rules.path-kind.slash */
const SLASH = "/";

/** @hime5 msch.oracle-rules.path-kind.dot */
const DOT = ".";

/** @hime5 msch.oracle-rules.path-kind.symbol-chars */
const SYMBOL_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_$.";

const fragmentStartOf = (specifier: string): Option.Option<number> => {
  if (Str.startsWith(HASH)(specifier)) {
    return pipe(
      Str.indexOf(HASH)(Str.slice(ONE)(specifier)),
      Option.map((index) => index + ONE),
    );
  }
  return Str.indexOf(HASH)(specifier);
};

const stripQueryAndHash = (specifier: string): string => {
  const withoutHash = Option.match(fragmentStartOf(specifier), {
    onNone: () => specifier,
    onSome: (index) => Str.slice(ZERO, index)(specifier),
  });
  return Option.match(Str.indexOf(QUERY)(withoutHash), {
    onNone: () => withoutHash,
    onSome: (index) => Str.slice(ZERO, index)(withoutHash),
  });
};

/** @hime5 msch.oracle-rules.path-kind.fixture-file-suffix */
const TEST_FIXTURE_FILE_SUFFIX = ".test.fixture.ts";

/** @hime5 msch.oracle-rules.path-kind.fixture-specifier-suffixes */
const TEST_FIXTURE_SPECIFIER_SUFFIXES: readonly string[] = [
  ".test.fixture",
  ".test.fixture.ts",
  ".test.fixture.tsx",
  ".test.fixture.js",
  ".test.fixture.mjs",
  ".test.fixture.cjs",
];

export const isTestFilename = (filename: string): boolean =>
  isTestFile(normalize(filename), { suffixes: TEST_FILE_SUFFIXES });

export const isTestFixtureFilename = (filename: string): boolean =>
  Str.endsWith(TEST_FIXTURE_FILE_SUFFIX)(normalize(filename));

export const isTestSpecifier = (specifier: string): boolean => {
  const cleaned = normalize(stripQueryAndHash(specifier));
  return pipe(
    TEST_SPECIFIER_SUFFIXES,
    Arr.some((suffix) => Str.endsWith(suffix)(cleaned)),
  );
};

export const isTestFixtureSpecifier = (specifier: string): boolean => {
  const cleaned = normalize(stripQueryAndHash(specifier));
  return pipe(
    TEST_FIXTURE_SPECIFIER_SUFFIXES,
    Arr.some((suffix) => Str.endsWith(suffix)(cleaned)),
  );
};

export const isFoundationPackage = (specifier: string): boolean =>
  Arr.contains(FOUNDATION_EXACT, specifier) ||
  pipe(
    FOUNDATION_PREFIXES,
    Arr.some((prefix) => Str.startsWith(prefix)(specifier)),
  );

const isValidSymbolSegment = (segment: string): boolean => {
  if (Str.isEmpty(segment)) {
    return false;
  }
  return pipe(
    Str.split("")(segment),
    Arr.every((char) => Str.includes(char)(SYMBOL_CHARS)),
  );
};

const hasValidFileSegments = (filePart: string): boolean =>
  Str.length(filePart) > Str.length(SRC_PREFIX) &&
  pipe(
    Str.split(SLASH)(filePart),
    Arr.every((segment) => !Str.isEmpty(segment) && segment !== DOT && segment !== DOT_DOT),
  );

const hasValidSymbolPart = (symbolPart: string): boolean =>
  !Str.isEmpty(symbolPart) &&
  !Str.includes(HASH)(symbolPart) &&
  pipe(Str.split(DOT)(symbolPart), Arr.every(isValidSymbolSegment));

export const isValidOwnsEntry = (entry: string): boolean => {
  if (!Str.startsWith(SRC_PREFIX)(entry) || Str.includes(" ")(entry)) {
    return false;
  }
  return pipe(
    Str.indexOf(HASH)(entry),
    Option.exists(
      (hashIndex) =>
        hasValidFileSegments(Str.slice(ZERO, hashIndex)(entry)) &&
        hasValidSymbolPart(Str.slice(hashIndex + ONE)(entry)),
    ),
  );
};

export const isValidProbeName = (name: string): boolean => {
  if (Str.includes(" ")(name)) {
    return false;
  }
  return pipe(
    Str.indexOf(HASH)(name),
    Option.exists((hashIndex) => {
      const left = Str.slice(ZERO, hashIndex)(name);
      const right = Str.slice(hashIndex + ONE)(name);
      return !Str.isEmpty(left) && !Str.isEmpty(right) && !Str.includes(HASH)(right);
    }),
  );
};
