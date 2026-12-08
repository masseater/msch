import { Option, Record as Rec, pipe } from "effect";
import { describe, expect, test } from "vite-plus/test";

import { CRASH, LOAD_FAILURE } from "./compat-start.ts";

/**
 * Shape of a regular expression literal, split into its source and flags.
 * @hime5 msch.test.compat-crash.regex-literal
 */
const LITERAL = /^\/(?<source>.+)\/(?<flags>[a-z]*)$/su;

/** Tests stderr against a pattern given as a regular expression literal. */
const matches = (literal: string, stderr: string): boolean => {
  const groups = pipe(
    Option.fromNullishOr(LITERAL.exec(literal)),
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

/** Tells whether stderr of a bin looks like a crash. */
const crashed = (stderr: string): boolean => matches(CRASH, stderr);

/** Tells whether stderr of a bin shows a module that failed to load. */
const unloaded = (stderr: string): boolean => matches(LOAD_FAILURE, stderr);

/**
 * Stderr of a test helper imported outside Vitest, which must count as a crash with a stack trace.
 * @hime5 msch.test.compat-crash.outside-runner-stderr
 */
const OUTSIDE_RUNNER =
  "Error: Vitest failed to access its internal state.\n    at getWorkerState (file:///node_modules/vitest/dist/utils.js:8:26)\n";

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

describe("the load failure pattern that compat runs imports against", () => {
  test("is one regular expression literal", () => {
    expect(LOAD_FAILURE).toMatch(LITERAL);
  });

  test("finds a module that does not load", () => {
    expect(unloaded("Error [ERR_MODULE_NOT_FOUND]: Cannot find package 'x'")).toBe(true);
  });

  test("lets an entry that only runs inside a test runner pass", () => {
    expect(unloaded(OUTSIDE_RUNNER)).toBe(false);
  });
});
