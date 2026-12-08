import { String as Str } from "effect";

/**
 * Separates the parts of a path.
 * @hime5 msch.workspace-patterns.separator
 */
const SEPARATOR = "/";

/**
 * Prefix of a glob that excludes paths.
 * @hime5 msch.workspace-patterns.negation
 */
const NEGATION = "!";

/**
 * Prefix that marks a path as relative to the current directory.
 * @hime5 msch.workspace-patterns.relative
 */
const RELATIVE = "./";

/** Drops a leading current-directory prefix from a path. */
export const withoutRelative = (target: string): string => {
  if (Str.startsWith(RELATIVE)(target)) {
    return Str.slice(RELATIVE.length)(target);
  }
  return target;
};

/** Places a workspace's glob under its directory, keeping an exclusion an exclusion. */
export const prefixed =
  (directory: string) =>
  (pattern: string): string => {
    if (Str.startsWith(NEGATION)(pattern)) {
      return `${NEGATION}${directory}${SEPARATOR}${Str.slice(NEGATION.length)(pattern)}`;
    }
    return `${directory}${SEPARATOR}${withoutRelative(pattern)}`;
  };
