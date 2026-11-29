import { PACKAGE_JSON_FILE } from "@r_masseater/masseater-utils/kestrion";
import { decodePackageJson } from "@r_masseater/masseater-utils/kestrion/npm";
import { Array as Arr, Effect, Option, Order, Predicate, String as Str, pipe } from "effect";

import { typeScriptCompiler } from "#/entities/project/index.ts";
import {
  isExpressionStatement,
  isImportDeclaration,
  isStringLiteral,
} from "#/shared/lib/compiler.ts";
import type { API, Node } from "#/shared/lib/compiler.ts";
import type { Problem, RuleName } from "#/shared/lib/problem.ts";
import { problemAt } from "#/shared/lib/problem.ts";
import { RepositoryFiles } from "#/shared/lib/repository-files.ts";
import { problemAtIndex } from "#/shared/lib/text-position.ts";

import type { Located } from "./optional-peers.ts";
import type { Used } from "./usage.ts";

const RULE: RuleName = "top-level-effect";
const CODE = /\.[cm]?[jt]sx?$/u;
const READ_CONCURRENCY = 16;
const IMPORT_MESSAGE =
  "imports a module only for its effect, but sideEffects in package.json does not list this file, so a bundler drops the import. Import what the module exports, or list the entry that exists for its effect in sideEffects.";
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
export const topLevelEffects = Effect.fn("topLevelEffects")(function* topLevelEffects(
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
    Arr.filter((file) => owned.has(file) && CODE.test(file)),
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

const BUNDLED_RULE: RuleName = "bundled-side-effects";
const START = 0;
const NAME_KEY = '"name"';

export interface Bundled {
  readonly root: string;
  readonly directory: string;
  readonly located: Located;
  readonly used: readonly Used[];
}

interface Undeclared {
  readonly directory: string;
  readonly name: string;
}

const packageDirectoryOf =
  (manifests: ReadonlySet<string>, files: RepositoryFiles["Service"]) =>
  (module: string): Option.Option<string> => {
    const parent = files.dirname(module);
    if (manifests.has(files.join(parent, PACKAGE_JSON_FILE))) {
      return Option.some(parent);
    }
    if (parent === module || parent === files.dirname(parent)) {
      return Option.none();
    }
    return packageDirectoryOf(manifests, files)(parent);
  };

const undeclaredAt = Effect.fn("undeclaredAt")(function* undeclaredAt(directory: string) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(files.join(directory, PACKAGE_JSON_FILE));
  return pipe(
    text,
    Option.flatMap(decodePackageJson),
    Option.filter(({ sideEffects }) => Predicate.isUndefined(sideEffects) || sideEffects === true),
    Option.map(({ name }): Undeclared => ({ directory, name: name ?? directory })),
  );
});

const undeclaredMessage =
  (files: RepositoryFiles["Service"], root: string) =>
  ({ directory, name }: Undeclared): string =>
    `bundles modules of \`${name}\`, whose package.json does not declare "sideEffects". A bundler reads that field from the package that owns each module, so it keeps every module that \`${name}\` re-exports, together with what those modules import, even when this package uses none of them. Declare "sideEffects": false in ${files.relative(root, files.join(directory, PACKAGE_JSON_FILE))}, and keep a module that must run for its effect out of that package.`;

const nameIndex = (source: string): number =>
  pipe(
    Str.indexOf(NAME_KEY)(source),
    Option.getOrElse(() => START),
  );

/** @internal */
export const bundledSideEffectProblems = Effect.fn("bundledSideEffectProblems")(
  function* bundledSideEffectProblems({ root, directory, located, used }: Bundled) {
    const files = yield* RepositoryFiles;
    const names = yield* files.ownedFiles(root);
    const owned = pipe(
      names,
      Arr.map((name) => files.join(root, name)),
    );
    const manifests = new Set(
      pipe(
        owned,
        Arr.filter((file) => files.basename(file) === PACKAGE_JSON_FILE),
      ),
    );
    const ownedSet = new Set(owned);
    const directories = pipe(
      used,
      Arr.flatMap(({ modules }) => modules),
      Arr.filter((module) => ownedSet.has(module)),
      Arr.flatMap((module) => Option.toArray(packageDirectoryOf(manifests, files)(module))),
      Arr.dedupe,
      Arr.filter((found) => found !== directory),
      Arr.sortBy(Order.String),
    );
    const undeclared = yield* Effect.forEach(directories, undeclaredAt, {
      concurrency: READ_CONCURRENCY,
    });
    const at = problemAtIndex(BUNDLED_RULE)(located.file, located.source);
    const index = nameIndex(located.source);
    return pipe(
      Arr.getSomes(undeclared),
      Arr.map((found) => at(index, undeclaredMessage(files, root)(found))),
    );
  },
);
