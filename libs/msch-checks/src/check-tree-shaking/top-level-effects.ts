import { SCRIPT_EXTENSIONS } from "@r_masseater/glossary";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { problemAt } from "@r_masseater/repo-kit/problem";
import { typeScriptCompiler } from "@r_masseater/repo-kit/project";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Predicate, pipe } from "effect";
import { extname } from "pathe";
import type { Node } from "tsrs/ast";
import { isExpressionStatement, isImportDeclaration, isStringLiteral } from "tsrs/ast/is";
import type { API } from "tsrs/sync";

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

export { bundledSideEffectProblems } from "./bundled-side-effects.ts";

/** @hime5 msch.top-level-effects.rule */
const RULE: RuleName = "top-level-effect";

/** @hime5 msch.top-level-effects.code-extensions */
const CODE_EXTENSIONS: ReadonlySet<string> = new Set(SCRIPT_EXTENSIONS);

/** @hime5 msch.top-level-effects.read-concurrency */
const READ_CONCURRENCY = 16;

/** @hime5 msch.top-level-effects.import-message */
const IMPORT_MESSAGE =
  "imports a module only for its effect, but sideEffects in package.json does not list this file, so a bundler drops the import. Import what the module exports, or list the entry that exists for its effect in sideEffects.";

/** @hime5 msch.top-level-effects.statement-message */
const STATEMENT_MESSAGE =
  "runs a statement at the top level for its effect, but sideEffects in package.json does not list this file, so a bundler drops the module when nothing it exports is used. Move the statement into a function that the caller runs, or list the entry that exists for its effect in sideEffects.";

const isEffect = (statement: Node): boolean => {
  if (isExpressionStatement(statement)) {
    return !isStringLiteral(statement.expression);
  }
  return isImportDeclaration(statement) && Predicate.isUndefined(statement.importClause);
};

const messageOf = (statement: Node): string => {
  if (isImportDeclaration(statement)) {
    return IMPORT_MESSAGE;
  }
  return STATEMENT_MESSAGE;
};

const problemsIn =
  (api: API) =>
  (file: string) =>
  (source: string): readonly Problem[] => {
    const retained = api.createSourceFile(file, source);
    const problems = pipe(
      retained.sourceFile.statements,
      Arr.fromIterable,
      Arr.filter(isEffect),
      Arr.map((statement) => problemAt({ rule: RULE, message: messageOf(statement) })(statement)),
    );
    retained.dispose();
    return problems;
  };

/** @internal */
export const topLevelEffects = Effect.fn(function* topLevelEffects(
  root: string,
  modules: readonly string[],
) {
  const files = yield* RepositoryFiles;
  const compiler = yield* typeScriptCompiler;
  const names = yield* files.ownedFiles(root);
  const owned = new Set(
    pipe(
      names,
      Arr.map((name) => files.join(root, name)),
    ),
  );
  const sources = pipe(
    modules,
    Arr.filter((file) => owned.has(file) && CODE_EXTENSIONS.has(extname(files.basename(file)))),
  );
  const found = yield* Effect.forEach(
    sources,
    (file) =>
      files.readFile(file).pipe(
        Effect.map((text) =>
          pipe(
            text,
            Option.map(problemsIn(compiler.api)(file)),
            Option.getOrElse((): readonly Problem[] => []),
          ),
        ),
      ),
    { concurrency: READ_CONCURRENCY },
  );
  return Arr.flatten(found);
}, Effect.scoped);
