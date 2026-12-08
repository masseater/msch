import { String as Str } from "effect";

/** @hime5 msch.workspace-patterns.separator */
const SEPARATOR = "/";

/** @hime5 msch.workspace-patterns.negation */
const NEGATION = "!";

/** @hime5 msch.workspace-patterns.relative */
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
