import { String as Str } from "effect";

/** @hime5 msch.workspace-patterns.separator Separates the parts of a path. */
const SEPARATOR = "/";

/** @hime5 msch.workspace-patterns.negation Prefix of a glob that excludes paths. */
const NEGATION = "!";

/** @hime5 msch.workspace-patterns.relative Prefix that marks a path as relative to the current directory. */
const RELATIVE = "./";

export const withoutRelative = (target: string): string => {
  if (Str.startsWith(RELATIVE)(target)) {
    return Str.slice(RELATIVE.length)(target);
  }
  return target;
};

export const prefixed =
  (directory: string) =>
  (pattern: string): string => {
    if (Str.startsWith(NEGATION)(pattern)) {
      return `${NEGATION}${directory}${SEPARATOR}${Str.slice(NEGATION.length)(pattern)}`;
    }
    return `${directory}${SEPARATOR}${withoutRelative(pattern)}`;
  };
