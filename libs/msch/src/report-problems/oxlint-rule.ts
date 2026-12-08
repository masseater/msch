import { describeFinding } from "@r_masseater/repo-kit/problem";
import type { Problem } from "@r_masseater/repo-kit/problem";
import { POSITION_BASE } from "@r_masseater/repo-kit/syntax";
import { Array as Arr, pipe } from "effect";
import type { Diagnostic, Plugin, Rule } from "vite-plus/lint/plugins";

/** @hime5 msch.oxlint-rule.problem-loader */
export type ProblemLoader = (cwd: string) => readonly Problem[];

const diagnosticOf = (problem: Problem): Diagnostic => ({
  message: describeFinding(problem),
  loc: { start: { line: problem.line, column: problem.column - POSITION_BASE } },
});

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

export const mschPlugin = (load: ProblemLoader): Plugin & { rules: { vocabulary: Rule } } => ({
  meta: { name: "msch" },
  rules: { vocabulary: vocabularyRule(load) },
});
