import {
  Array as Arr,
  Effect,
  Option,
  Order,
  Record as Rec,
  Schema,
  String as Str,
  pipe,
} from "effect";

import { SyntaxKind } from "#/compiler.ts";
import type { Checker, ParsedCommandLine } from "#/compiler.ts";
import type { DependencyEntry } from "#/package-dependencies.ts";
import { RepositoryFiles, cacheDirectoryOf } from "#/repository-files.ts";

import { implementationFingerprint } from "./implementation.ts";
import { indexOfEntry, mergeIndexes } from "./library.ts";
import type { LibraryIndex } from "./library.ts";

/** @hime5 repo-kit.library-cache.tool-name */
const TOOL_NAME = "repo-kit";

/** @hime5 repo-kit.library-cache.directory */
const LIBRARY_DIRECTORY = "library";

/** @hime5 repo-kit.library-cache.suffix */
const SUFFIX = ".json";

/** @hime5 repo-kit.library-cache.lockfile */
const LOCKFILE = "pnpm-lock.yaml";

/** @hime5 repo-kit.library-cache.installed-segment */
const INSTALLED_SEGMENT = "/node_modules/";

/** @hime5 repo-kit.library-cache.separator */
const SEPARATOR = "\n";

/** @hime5 repo-kit.library-cache.path-options */
const PATH_OPTIONS: ReadonlySet<string> = new Set([
  "configFilePath",
  "pathsBasePath",
  "rootDir",
  "rootDirs",
  "outDir",
  "outFile",
  "declarationDir",
  "tsBuildInfoFile",
  "project",
  "plugins",
]);

/** @hime5 repo-kit.library-cache.value-schema */
const ValueSchema = Schema.Union([Schema.String, Schema.Finite]);

/** @hime5 repo-kit.library-cache.vocabulary-schema */
const VocabularySchema = Schema.Struct({
  specifier: Schema.String,
  typeName: Schema.String,
  vocabulary: Schema.Struct({
    values: Schema.Array(ValueSchema),
    admitsUnnamedValues: Schema.Boolean,
  }),
});

/** @hime5 repo-kit.library-cache.declaration-schema */
const DeclarationSchema = Schema.Struct({
  file: Schema.String,
  pos: Schema.Int,
  kind: Schema.Enum(SyntaxKind),
});

/** @hime5 repo-kit.library-cache.shape-schema */
const ShapeSchema = Schema.Struct({
  specifier: Schema.String,
  typeName: Schema.String,
  form: Schema.Literals(["declared", "schema"]),
  declaration: DeclarationSchema,
  propertyNames: Schema.Array(Schema.String),
});

/** @hime5 repo-kit.library-cache.index-schema */
const IndexSchema = Schema.Struct({
  vocabularies: Schema.Array(VocabularySchema),
  shapes: Schema.Array(ShapeSchema),
  typeNames: Schema.Array(Schema.String),
  tagNames: Schema.Array(Schema.String),
});

/** @hime5 repo-kit.library-cache.stored-schema */
const StoredSchema = Schema.Struct({ identity: Schema.String, index: IndexSchema });

/** @hime5 repo-kit.library-cache.stored-json */
const StoredJson = Schema.fromJsonString(StoredSchema);

/** @hime5 repo-kit.library-cache.options-json */
const OptionsJson = Schema.fromJsonString(Schema.Unknown);

/** @hime5 repo-kit.library-cache.options-record */
const OptionsRecord = Schema.Record(Schema.String, Schema.Unknown);

export interface Memory<Value> {
  readonly held: (key: string) => Option.Option<Value>;
  readonly keep: (key: string, value: Value) => void;
}

/** @hime5 repo-kit.library-cache.library-cache */
export interface LibraryCache {
  readonly indexes: Memory<LibraryIndex>;
  readonly fingerprints: Memory<Option.Option<string>>;
}

const memoryOf = <Value>(): Memory<Value> => {
  const values = new Map<string, Value>();
  return {
    held: (key) => Option.fromUndefinedOr(values.get(key)),
    keep: (key, value): void => {
      values.set(key, value);
    },
  };
};

export const libraryCache = (): LibraryCache => ({
  indexes: memoryOf<LibraryIndex>(),
  fingerprints: memoryOf<Option.Option<string>>(),
});

/** @hime5 repo-kit.library-cache.library-scope */
export interface LibraryScope {
  readonly cache: LibraryCache;
  readonly root: string;
  readonly options: string;
}

const entryName = ([name]: readonly [string, unknown]): string => name;

const entriesOf = (options: unknown): readonly (readonly [string, unknown])[] =>
  pipe(
    Schema.decodeUnknownOption(OptionsRecord)(options),
    Option.map(Rec.toEntries),
    Option.getOrElse((): readonly (readonly [string, unknown])[] => []),
  );

export const optionsKeyOf = (
  options: ParsedCommandLine["options"],
): Effect.Effect<string, never, RepositoryFiles> =>
  Effect.gen(function* hashOptions() {
    const files = yield* RepositoryFiles;
    const stable = pipe(
      entriesOf(options),
      Arr.filter(([name]) => !PATH_OPTIONS.has(name)),
      Arr.sortBy(Order.mapInput(Order.String, entryName)),
    );
    const text = yield* Schema.encodeEffect(OptionsJson)(stable).pipe(Effect.orDie);
    return yield* files.hash(text);
  });

const hashedFingerprint = (
  lockfile: string,
): Effect.Effect<Option.Option<string>, never, RepositoryFiles> =>
  Effect.gen(function* hashLockfile() {
    const files = yield* RepositoryFiles;
    const implementation = yield* implementationFingerprint(import.meta.filename);
    const lock = yield* files.hash(lockfile);
    return Option.some(`${implementation}${SEPARATOR}${lock}`);
  });

const readFingerprint = (
  root: string,
): Effect.Effect<Option.Option<string>, never, RepositoryFiles> =>
  Effect.gen(function* readLockfile() {
    const files = yield* RepositoryFiles;
    const lockfile = yield* files.readFile(files.join(root, LOCKFILE));
    return yield* Option.match(lockfile, {
      onNone: () => Effect.succeed(Option.none<string>()),
      onSome: hashedFingerprint,
    });
  });

const fingerprintOf = (
  scope: LibraryScope,
): Effect.Effect<Option.Option<string>, never, RepositoryFiles> =>
  Option.match(scope.cache.fingerprints.held(scope.root), {
    onSome: (held) => Effect.succeed(held),
    onNone: () =>
      readFingerprint(scope.root).pipe(
        Effect.tap((fingerprint) =>
          Effect.sync(() => {
            scope.cache.fingerprints.keep(scope.root, fingerprint);
          }),
        ),
      ),
  });

const isInstalled = (entry: DependencyEntry): boolean =>
  Str.includes(INSTALLED_SEGMENT)(entry.declarationsPath);

const memoryKeyOf = (scope: LibraryScope, entry: DependencyEntry): string =>
  pipe([scope.root, scope.options, entry.declarationsPath], Arr.join(SEPARATOR));

const identityOf = (scope: LibraryScope, fingerprint: string, entry: DependencyEntry): string =>
  pipe([fingerprint, scope.root, scope.options, entry.declarationsPath], Arr.join(SEPARATOR));

const persistedIdentityOf = (
  scope: LibraryScope,
  entry: DependencyEntry,
): Effect.Effect<Option.Option<string>, never, RepositoryFiles> =>
  fingerprintOf(scope).pipe(
    Effect.map((fingerprint) =>
      pipe(
        fingerprint,
        Option.filter(() => isInstalled(entry)),
        Option.map((held) => identityOf(scope, held, entry)),
      ),
    ),
  );

const storedFile = (
  scope: LibraryScope,
  identity: string,
): Effect.Effect<string, never, RepositoryFiles> =>
  Effect.gen(function* locateStored() {
    const files = yield* RepositoryFiles;
    const name = yield* files.hash(identity);
    return files.join(
      scope.root,
      ...cacheDirectoryOf(TOOL_NAME),
      LIBRARY_DIRECTORY,
      `${name}${SUFFIX}`,
    );
  });

const readStored = (
  scope: LibraryScope,
  identity: string,
): Effect.Effect<Option.Option<LibraryIndex>, never, RepositoryFiles> =>
  Effect.gen(function* readIndex() {
    const files = yield* RepositoryFiles;
    const text = yield* storedFile(scope, identity).pipe(Effect.flatMap(files.readFile));
    return pipe(
      text,
      Option.flatMap(Schema.decodeUnknownOption(StoredJson)),
      Option.filter((stored) => stored.identity === identity),
      Option.map((stored) => stored.index),
    );
  });

const writeStored = (
  scope: LibraryScope,
  identity: string,
  index: LibraryIndex,
): Effect.Effect<void, never, RepositoryFiles> =>
  Effect.gen(function* writeIndex() {
    const files = yield* RepositoryFiles;
    const file = yield* storedFile(scope, identity);
    const text = yield* Schema.encodeEffect(StoredJson)({ identity, index }).pipe(Effect.orDie);
    yield* files.writeFile(file, text);
  });

const resolvedIndex = (
  scope: LibraryScope,
  compute: Effect.Effect<LibraryIndex>,
  persisted: Option.Option<string>,
): Effect.Effect<LibraryIndex, never, RepositoryFiles> =>
  Option.match(persisted, {
    onNone: () => compute,
    onSome: (identity) =>
      readStored(scope, identity).pipe(
        Effect.flatMap(
          Option.match({
            onSome: (found) => Effect.succeed(found),
            onNone: () =>
              compute.pipe(Effect.tap((computed) => writeStored(scope, identity, computed))),
          }),
        ),
      ),
  });

const indexOfCached = (
  scope: LibraryScope,
  checker: Checker,
  entry: DependencyEntry,
): Effect.Effect<LibraryIndex, never, RepositoryFiles> =>
  Option.match(scope.cache.indexes.held(memoryKeyOf(scope, entry)), {
    onSome: (held) => Effect.succeed(held),
    onNone: () =>
      persistedIdentityOf(scope, entry).pipe(
        Effect.flatMap((persisted) =>
          resolvedIndex(
            scope,
            Effect.sync(() => indexOfEntry(checker)(entry)),
            persisted,
          ),
        ),
        Effect.tap((index) =>
          Effect.sync(() => {
            scope.cache.indexes.keep(memoryKeyOf(scope, entry), index);
          }),
        ),
      ),
  });

export const libraryIndexOf = (
  scope: LibraryScope,
  checker: Checker,
  entries: readonly DependencyEntry[],
): Effect.Effect<LibraryIndex, never, RepositoryFiles> =>
  Effect.forEach(entries, (entry) => indexOfCached(scope, checker, entry), {
    concurrency: 1,
  }).pipe(Effect.map(mergeIndexes));
