import { Option, Record as Rec, pipe } from "effect";
import { describe, expect, test } from "vite-plus/test";

import { CRASH } from "./compat.ts";

const LITERAL = /^\/(?<source>.+)\/(?<flags>[a-z]*)$/su;

const crashed = (stderr: string): boolean => {
  const groups = pipe(
    Option.fromNullishOr(LITERAL.exec(CRASH)),
    Option.flatMapNullishOr((match) => match.groups),
  );
  const part = (name: string): string =>
    pipe(
      groups,
      Option.flatMap(Rec.get(name)),
      Option.getOrElse(() => ""),
    );
  const [source, flags] = [part("source"), part("flags")];
  return new RegExp(source, flags).test(stderr);
};

describe("the crash pattern that compat runs bins against", () => {
  test("is one regular expression literal", () => {
    expect(CRASH).toMatch(LITERAL);
  });

  test("finds a stack trace", () => {
    expect(crashed("UsageError: usage\n    at main (file:///bin/tool.js:3:9)\n")).toBe(true);
  });

  test("finds a module that does not load", () => {
    expect(crashed("Error [ERR_MODULE_NOT_FOUND]: Cannot find package 'x'")).toBe(true);
  });

  test("lets a one-line usage error pass", () => {
    expect(crashed("tool: usage: tool <file>\n")).toBe(false);
  });
});
