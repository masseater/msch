import { Array as Arr, Option, Predicate, pipe } from "effect";
import type { ESTree, Rule } from "vite-plus/lint/plugins";

/** @hime5 msch.re-export-only-entries.message */
const MESSAGE =
  'An index file is only the entry of its directory: it holds nothing but `export { name } from "./file.ts"`. Move everything else, imports included, into a file named after what it does, and re-export from there the names that other modules use.';

const isReExport = (statement: ESTree.Program["body"][number]): boolean =>
  statement.type === "ExportAllDeclaration" ||
  (statement.type === "ExportNamedDeclaration" && statement.source !== null);

/** @hime5 msch.re-export-only-entries.rule */
export const reExportOnlyEntries: Rule = {
  meta: { type: "problem" },
  create: (context) => ({
    Program: ({ body }): void => {
      const found = pipe(body, Arr.findFirst(Predicate.not(isReExport)));
      if (Option.isSome(found)) {
        context.report({ node: found.value, message: MESSAGE });
      }
    },
  }),
};
