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

/**
 * Matches a specifier that points at a file next to the importer, starting with ./ or ../, so the
 * walk follows it into the workspace.
 * @hime5 msch.import-graph.relative-specifier
 */
const RELATIVE = /^\.\.?(?:\/|$)/u;

/**
 * Prefix of a package.json subpath import, which resolves through the workspace's own import map
 * rather than to another package.
 * @hime5 msch.import-graph.subpath-import-prefix
 */
const SUBPATH_IMPORT = "#";

/**
 * Placeholder in an import map pattern that stands for the rest of the specifier.
 * @hime5 msch.import-graph.import-map-wildcard
 */
const WILDCARD = "*";

/**
 * Endings tried in order when resolving an extensionless local specifier to a real source file.
 * @hime5 msch.import-graph.source-suffixes
 */
const SOURCE_SUFFIXES = ["", ".ts", ".tsx", "/index.ts"] as const;

/**
 * Recognizes a package.json imports field whose targets are plain strings, the only form the walk
 * can follow.
 */
const isImportMap = Schema.is(Schema.Record(Schema.String, Schema.String));

/**
 * What resolving one workspace's imports needs: the compiler API, the workspace directory and its
 * import map.
 */
interface Graph {
  readonly api: API;
  readonly directory: string;
  readonly imports: Readonly<Record<string, string>>;
}

/**
 * State of the traversal over local files: files still to read, files already read, and the
 * packages found so far.
 */
interface Walk {
  readonly pending: readonly string[];
  readonly visited: HashSet.HashSet<string>;
  readonly packages: HashSet.HashSet<string>;
}

/**
 * Where an import leads: a local source file on success, or the name of an external package on
 * failure.
 */
type Reference = Result.Result<string, string>;

/**
 * Tells whether an import or export statement is erased at runtime, so it adds no installed
 * dependency.
 */
const isTypeOnly = (statement: Node): boolean => {
  if (isImportDeclaration(statement)) {
    return pipe(
      Option.fromUndefinedOr(statement.importClause),
      Option.exists((clause) => clause.phaseModifier === SyntaxKind.TypeKeyword),
    );
  }
  return isExportDeclaration(statement) && statement.isTypeOnly;
};

/**
 * Module specifier of a statement that survives compilation, skipping imports and exports only of
 * types.
 */
const runtimeSpecifierOf = (statement: Node): Option.Option<string> =>
  Option.filter(moduleSpecifierOf(statement), () => !isTypeOnly(statement));

/** Parses a source file and lists the module specifiers it loads at runtime. */
const specifiersIn = (api: API, file: string, text: string): readonly string[] => {
  const retained = api.createSourceFile(file, text);
  const found = pipe(retained.sourceFile.statements, Arr.fromIterable, Arr.map(runtimeSpecifierOf));
  retained.dispose();
  return Arr.getSomes(found);
};

/**
 * Resolves a subpath specifier against the import map, expanding a wildcard pattern into its target
 * path.
 */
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

/** Finds the first suffixed candidate for a path that exists as a file, if any. */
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

/** Resolves a relative or subpath specifier to the source file it names inside the workspace. */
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

/** Classifies one specifier as a local file to follow or an external package the entry pulls in. */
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

/**
 * Reads one file and splits its runtime imports into external packages and local files to visit
 * next.
 */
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

/**
 * Walks local files breadth-first from the pending ones and collects every external package they
 * reach.
 */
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

/**
 * Lists, for each entry file of a workspace, the external packages its runtime import graph
 * reaches, so install size can be measured per entry.
 * @internal
 */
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
