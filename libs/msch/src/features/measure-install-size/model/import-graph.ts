import { PACKAGE_JSON_FILE } from "@r_masseater/node-repo/kestrion";
import { decodePackageJson } from "@r_masseater/node-repo/kestrion/npm";
import {
  SyntaxKind,
  isExportDeclaration,
  isImportDeclaration,
} from "@r_masseater/repo-kit/compiler";
import type { API, Node } from "@r_masseater/repo-kit/compiler";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { moduleSpecifierOf } from "@r_masseater/repo-kit/syntax";
import {
  Array as Arr,
  Effect,
  HashSet,
  Option,
  Record as Rec,
  Result,
  Schema,
  String as Str,
  pipe,
} from "effect";

import { packageNameOf } from "#/shared/lib/package-name.ts";

/** @hime5 msch.import-graph.relative-specifier Matches a specifier that points at a file next to the importer, starting with ./ or ../, so the walk follows it into the workspace. */
const RELATIVE = /^\.\.?(?:\/|$)/u;

/** @hime5 msch.import-graph.subpath-import-prefix Prefix of a package.json subpath import, which resolves through the workspace's own import map rather than to another package. */
const SUBPATH_IMPORT = "#";

/** @hime5 msch.import-graph.import-map-wildcard Placeholder in an import map pattern that stands for the rest of the specifier. */
const WILDCARD = "*";

/** @hime5 msch.import-graph.source-suffixes Endings tried in order when resolving an extensionless local specifier to a real source file. */
const SOURCE_SUFFIXES = ["", ".ts", ".tsx", "/index.ts"] as const;

const isImportMap = Schema.is(Schema.Record(Schema.String, Schema.String));

interface Graph {
  readonly api: API;
  readonly directory: string;
  readonly imports: Readonly<Record<string, string>>;
}

interface Walk {
  readonly pending: readonly string[];
  readonly visited: HashSet.HashSet<string>;
  readonly packages: HashSet.HashSet<string>;
}

type Reference = Result.Result<string, string>;

const isTypeOnly = (statement: Node): boolean => {
  if (isImportDeclaration(statement)) {
    return pipe(
      Option.fromUndefinedOr(statement.importClause),
      Option.exists((clause) => clause.phaseModifier === SyntaxKind.TypeKeyword),
    );
  }
  return isExportDeclaration(statement) && statement.isTypeOnly;
};

const runtimeSpecifierOf = (statement: Node): Option.Option<string> =>
  Option.filter(moduleSpecifierOf(statement), () => !isTypeOnly(statement));

const specifiersIn = (api: API, file: string, text: string): readonly string[] => {
  const retained = api.createSourceFile(file, text);
  const found = pipe(retained.sourceFile.statements, Arr.fromIterable, Arr.map(runtimeSpecifierOf));
  retained.dispose();
  return Arr.getSomes(found);
};

const subpathTarget = (
  imports: Readonly<Record<string, string>>,
  specifier: string,
): Option.Option<string> =>
  pipe(
    Rec.toEntries(imports),
    Arr.findFirst(([pattern, target]) => {
      if (!Str.endsWith(WILDCARD)(pattern)) {
        return Option.liftPredicate(target, () => pattern === specifier);
      }
      const prefix = Str.replace(WILDCARD, "")(pattern);
      return Option.liftPredicate(
        Str.replace(WILDCARD, Str.replace(prefix, "")(specifier))(target),
        () => Str.startsWith(prefix)(specifier),
      );
    }),
  );

const existingSource = Effect.fn("existingSource")(function* existingSource(base: string) {
  const files = yield* RepositoryFiles;
  const found = yield* Effect.forEach(
    SOURCE_SUFFIXES,
    (suffix) => {
      const candidate = `${base}${suffix}`;
      return files
        .isDirectory(candidate)
        .pipe(
          Effect.map((directory) =>
            Option.liftPredicate(candidate, () =>
              Option.exists(directory, (isDirectory) => !isDirectory),
            ),
          ),
        );
    },
    { concurrency: 1 },
  );
  return Arr.head(Arr.getSomes(found));
});

const localFile = Effect.fn("localFile")(function* localFile(
  { directory, imports }: Graph,
  from: string,
  specifier: string,
) {
  const files = yield* RepositoryFiles;
  if (RELATIVE.test(specifier)) {
    return yield* existingSource(files.resolve(files.dirname(from), specifier));
  }
  const target = subpathTarget(imports, specifier);
  if (Option.isNone(target)) {
    return Option.none<string>();
  }
  return yield* existingSource(files.resolve(directory, target.value));
});

const referenceOf = (
  graph: Graph,
  from: string,
  specifier: string,
): Effect.Effect<Option.Option<Reference>, never, RepositoryFiles> => {
  if (RELATIVE.test(specifier) || Str.startsWith(SUBPATH_IMPORT)(specifier)) {
    return localFile(graph, from, specifier).pipe(Effect.map(Option.map(Result.succeed)));
  }
  const name = packageNameOf(specifier);
  return Effect.succeedSome(Result.fail(name));
};

const referencesIn = Effect.fn("referencesIn")(function* referencesIn(graph: Graph, file: string) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(file);
  const specifiers = Option.match(text, {
    onNone: (): readonly string[] => [],
    onSome: (source) => specifiersIn(graph.api, file, source),
  });
  const references = yield* Effect.forEach(
    specifiers,
    (specifier) => referenceOf(graph, file, specifier),
    { concurrency: 1 },
  );
  const found = Arr.getSomes(references);
  return { packages: Arr.getFailures(found), sources: Arr.getSuccesses(found) };
});

const packagesFrom = (
  graph: Graph,
  walk: Walk,
): Effect.Effect<HashSet.HashSet<string>, never, RepositoryFiles> =>
  Arr.match(walk.pending, {
    onEmpty: () => Effect.succeed(walk.packages),
    onNonEmpty: ([next, ...rest]) => {
      if (HashSet.has(walk.visited, next)) {
        return packagesFrom(graph, { ...walk, pending: rest });
      }
      return referencesIn(graph, next).pipe(
        Effect.flatMap(({ packages, sources }) =>
          packagesFrom(graph, {
            pending: [...rest, ...sources],
            visited: HashSet.add(walk.visited, next),
            packages: HashSet.union(walk.packages, HashSet.fromIterable(packages)),
          }),
        ),
      );
    },
  });

/** @internal */
export const packagesByEntry = Effect.fn("packagesByEntry")(function* packagesByEntry(
  api: API,
  directory: string,
  entries: readonly string[],
) {
  const files = yield* RepositoryFiles;
  const manifest = yield* files.readFile(files.join(directory, PACKAGE_JSON_FILE));
  const imports = pipe(
    manifest,
    Option.flatMap(decodePackageJson),
    Option.flatMap((found) => Option.liftPredicate(found.imports, isImportMap)),
    Option.getOrElse((): Readonly<Record<string, string>> => ({})),
  );
  const graph: Graph = { api, directory, imports };
  return yield* Effect.forEach(
    entries,
    (entry) =>
      packagesFrom(graph, {
        pending: [entry],
        visited: HashSet.empty(),
        packages: HashSet.empty(),
      }).pipe(Effect.map((packages) => [entry, packages] as const)),
    { concurrency: 1 },
  );
});
