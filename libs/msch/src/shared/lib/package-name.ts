import { Array as Arr, String as Str, pipe } from "effect";

/**
 * Starts the name of a scoped package.
 * @hime5 msch.package-name.scope
 */
const SCOPE = "@";

/**
 * Separates the scope, name and subpath of an import.
 * @hime5 msch.package-name.separator
 */
const SEPARATOR = "/";

/**
 * A scoped package name spans the scope and the name.
 * @hime5 msch.package-name.scoped-segments
 */
const SCOPED_SEGMENTS = 2;

/**
 * An unscoped package name is one segment.
 * @hime5 msch.package-name.plain-segments
 */
const PLAIN_SEGMENTS = 1;

/** Tells how many segments of an import belong to the package name. */
const segmentCount = (specifier: string): number => {
  if (Str.startsWith(SCOPE)(specifier)) {
    return SCOPED_SEGMENTS;
  }
  return PLAIN_SEGMENTS;
};

/** Finds the package an import specifier refers to, dropping its subpath. */
export const packageNameOf = (specifier: string): string =>
  pipe(Str.split(specifier, SEPARATOR), Arr.take(segmentCount(specifier)), Arr.join(SEPARATOR));
