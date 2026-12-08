import { describeFinding } from "@r_masseater/repo-kit/problem";
import type { Problem } from "@r_masseater/repo-kit/problem";
import { POSITION_BASE } from "@r_masseater/repo-kit/syntax";
import { Array as Arr, pipe } from "effect";
import type { Diagnostic, Plugin, Rule } from "vite-plus/lint/plugins";

/** Function returning msch findings for a working directory, supplied to the lint plugin. */
export type ProblemLoader = (cwd: string) => readonly Problem[];

/** Converts a finding into a lint diagnostic with a zero-based column. */
const diagnosticOf = (problem: Problem): Diagnostic => ({
  message: describeFinding(problem),
  loc: { start: { line: problem.line, column: problem.column - POSITION_BASE } },
});

/** Lint rule that reports the loaded findings belonging to the file being linted. */
const vocabularyRule = (load: ProblemLoader): Rule => ({
  create: (context) => ({
    Program: (): void => {
      const problems = pipe(
        load(context.cwd),
        Arr.filter((problem) => problem.file === context.filename),
      );
      for (const problem of problems) {
        context.report(diagnosticOf(problem));
      }
    },
  }),
});

/** Lint plugin exposing msch findings to oxlint so they appear in editor and lint output. */
export const mschPlugin = (load: ProblemLoader): Plugin & { rules: { vocabulary: Rule } } => ({
  meta: { name: "msch" },
  rules: { vocabulary: vocabularyRule(load) },
});
