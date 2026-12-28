import { builtinModules } from "node:module";

import { bundleErrorDetail } from "@r_masseater/msch-workspace/bundle-error";
import { packageNameOf } from "@r_masseater/msch-workspace/package-name";
import { toPosix } from "@r_masseater/quinvaro";
import {
  Array as Arr,
  Effect,
  Option,
  Order,
  Predicate,
  Record as Rec,
  Schema,
  String as Str,
  pipe,
} from "effect";
import { isAbsolute } from "pathe";
import { rolldown } from "rolldown";
import type { InputOptions, OutputChunk } from "rolldown";

/** @hime5 msch.consumer-bundle.virtual-prefix */
const VIRTUAL_PREFIX = "\0";

/** @hime5 msch.consumer-bundle.virtual */
const VIRTUAL = `${VIRTUAL_PREFIX}tree-shaking-consumer`;

/** @hime5 msch.consumer-bundle.node-protocol */
const NODE_PROTOCOL = "node:";

/** @hime5 msch.consumer-bundle.subpath-import */
const SUBPATH_IMPORT = "#";

/** @hime5 msch.consumer-bundle.relative-prefix */
const RELATIVE_PREFIX = ".";

/** @hime5 msch.consumer-bundle.namespace */
const NAMESPACE = "namespace";

/** @hime5 msch.consumer-bundle.quoted */
const Quoted = Schema.fromJsonString(Schema.String);

const quote = (text: string): string =>
  pipe(
    Schema.encodeOption(Quoted)(text),
    Option.getOrElse(() => text),
  );

/** @hime5 msch.consumer-bundle.builtins */
const builtins: ReadonlySet<string> = new Set(builtinModules);

/** @hime5 msch.consumer-bundle.effectful */
export type Effectful = (id: string) => boolean;

export const always: Effectful = () => true;

export const never: Effectful = () => false;

/** @hime5 msch.consumer-bundle.bundle-scope */
export interface BundleScope {
  readonly declared: readonly string[];
  readonly bundled: readonly (string | RegExp)[];
  readonly external: readonly (string | RegExp)[];
}

/** @hime5 msch.consumer-bundle.kept */
export interface Kept {
  readonly modules: readonly string[];
  readonly packages: readonly string[];
  readonly startup: readonly string[];
}

/** @hime5 msch.consumer-bundle.consumer */
export interface Consumer {
  readonly entry: string;
  readonly member: Option.Option<string>;
}

/** @hime5 msch.consumer-bundle.bundle-input */
export type BundleInput =
  | { readonly kind: "consumer"; readonly consumer: Consumer }
  | { readonly kind: "program"; readonly file: string };

const taggedError = Schema.TaggedError;

export class BundleFailed extends taggedError<BundleFailed, { readonly brand: unique symbol }>()(
  "BundleFailed",
  { detail: Schema.String },
) {}

const failed = (error: unknown): BundleFailed =>
  BundleFailed.make({ detail: bundleErrorDetail(error) });

const isBare = (specifier: string): boolean =>
  !Str.startsWith(RELATIVE_PREFIX)(specifier) &&
  !Str.startsWith(SUBPATH_IMPORT)(specifier) &&
  !isAbsolute(toPosix(specifier)) &&
  !Str.startsWith(VIRTUAL_PREFIX)(specifier);

const isBuiltin = (specifier: string): boolean =>
  Str.startsWith(NODE_PROTOCOL)(specifier) || builtins.has(packageNameOf(specifier));

const matchesPattern =
  (name: string) =>
  (pattern: string | RegExp): boolean => {
    if (Predicate.isString(pattern)) {
      return pattern === name;
    }
    return pattern.test(name);
  };

const isListedIn = (patterns: readonly (string | RegExp)[], name: string): boolean =>
  pipe(patterns, Arr.some(matchesPattern(name)));

const isExternal =
  ({ declared, bundled, external }: BundleScope) =>
  (specifier: string, importer: string | undefined): boolean =>
    Predicate.isNotUndefined(importer) &&
    isBare(specifier) &&
    (isBuiltin(specifier) ||
      isListedIn(external, specifier) ||
      (Arr.contains(declared, packageNameOf(specifier)) &&
        !isListedIn(bundled, packageNameOf(specifier))));

const consumerSource = ({ entry, member }: Consumer): string =>
  Option.match(member, {
    onNone: () => `export * from ${quote(entry)};\n`,
    onSome: (name) =>
      `import * as ${NAMESPACE} from ${quote(entry)};\nglobalThis.used = ${NAMESPACE}[${quote(name)}];\n`,
  });

const baseOptions = (scope: BundleScope, effectful: Effectful): InputOptions => ({
  platform: "node",
  logLevel: "silent",
  external: isExternal(scope),
  treeshake: { moduleSideEffects: effectful },
});

const consumerPlugin = (consumer: Consumer): InputOptions["plugins"] => [
  {
    name: "tree-shaking-consumer",
    resolveId: (id: string): string | undefined =>
      Option.getOrUndefined(Option.liftPredicate(id, (value) => value === VIRTUAL)),
    load: (id: string): string | undefined =>
      Option.getOrUndefined(
        pipe(
          Option.liftPredicate(id, (value) => value === VIRTUAL),
          Option.map(() => consumerSource(consumer)),
        ),
      ),
  },
];

const optionsFor = (scope: BundleScope, input: BundleInput, effectful: Effectful): InputOptions => {
  const base = baseOptions(scope, effectful);
  if (input.kind === "program") {
    return { ...base, input: input.file };
  }
  return { ...base, input: VIRTUAL, plugins: consumerPlugin(input.consumer) };
};

const isChunk = (item: { readonly type: string }): item is OutputChunk => item.type === "chunk";

const packagesIn = (specifiers: readonly string[]): readonly string[] =>
  pipe(
    specifiers,
    Arr.filter((specifier) => isBare(specifier) && !isBuiltin(specifier)),
    Arr.map(packageNameOf),
    Arr.dedupe,
    Arr.sortBy(Order.String),
  );

const importsOf =
  (byFile: Readonly<Record<string, OutputChunk>>) =>
  (file: string): readonly string[] =>
    Option.match(Rec.get(byFile, file), { onNone: () => [], onSome: (chunk) => chunk.imports });

const reachedFrom = (
  byFile: Readonly<Record<string, OutputChunk>>,
  files: readonly string[],
): readonly string[] => {
  const next = pipe(files, Arr.flatMap(importsOf(byFile)), Arr.prependAll(files), Arr.dedupe);
  if (next.length === files.length) {
    return files;
  }
  return reachedFrom(byFile, next);
};

const loadedAtStartup = (chunks: readonly OutputChunk[]): readonly OutputChunk[] => {
  const byFile = Rec.fromIterableWith(chunks, (chunk) => [chunk.fileName, chunk] as const);
  const entries = pipe(
    chunks,
    Arr.filter((chunk) => chunk.isEntry),
    Arr.map((chunk) => chunk.fileName),
  );
  return pipe(
    reachedFrom(byFile, entries),
    Arr.flatMap((file) => Option.toArray(Rec.get(byFile, file))),
  );
};

const keptBy = (chunks: readonly OutputChunk[]): Kept => ({
  modules: pipe(
    chunks,
    Arr.flatMap((chunk) => Rec.keys(chunk.modules)),
    Arr.filter((id) => !Str.startsWith(VIRTUAL_PREFIX)(id)),
    Arr.dedupe,
    Arr.sortBy(Order.String),
  ),
  packages: packagesIn(
    pipe(
      chunks,
      Arr.flatMap((chunk) => [...chunk.imports, ...chunk.dynamicImports]),
    ),
  ),
  startup: packagesIn(
    pipe(
      loadedAtStartup(chunks),
      Arr.flatMap((chunk) => chunk.imports),
    ),
  ),
});

const generate = (options: InputOptions): Effect.Effect<readonly OutputChunk[], BundleFailed> =>
  Effect.acquireUseRelease(
    Effect.tryPromise({ try: () => rolldown(options), catch: failed }),
    (bundle) => Effect.tryPromise({ try: () => bundle.generate({ format: "esm" }), catch: failed }),
    (bundle) => Effect.promise(() => bundle.close()),
  ).pipe(Effect.map(({ output }) => pipe(output, Arr.filter(isChunk))));

export const keptIn = Effect.fn(function* keptIn(
  scope: BundleScope,
  input: BundleInput,
  effectful: Effectful,
) {
  const chunks = yield* generate(optionsFor(scope, input, effectful));
  return keptBy(chunks);
});

export const exportNamesOf = Effect.fn(function* exportNamesOf(scope: BundleScope, entry: string) {
  const chunks = yield* generate(optionsFor(scope, { kind: "program", file: entry }, always));
  return pipe(
    chunks,
    Arr.flatMap((chunk) => chunk.exports),
    Arr.dedupe,
  );
});
