import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Predicate, Schema, pipe } from "effect";
import { parse } from "vite-plus";

import { KeySchema, childrenOf, keyName, stringsIn } from "./config-literal.ts";

/**
 * Property of an Alchemy resource that names the file it deploys.
 * @hime5 msch.deploy-entries.main-key
 */
const MAIN_KEY = "main";

/**
 * Alchemy namespace of sites built by a framework, whose main is built rather than bundled.
 * @hime5 msch.deploy-entries.framework-sites
 */
const FRAMEWORK_SITES = "Website";

/**
 * How many stack files are read at once.
 * @hime5 msch.deploy-entries.read-concurrency
 */
const READ_CONCURRENCY = 16;

/**
 * Recognizes TypeScript files, where stacks are written.
 * @hime5 msch.deploy-entries.script
 */
const SCRIPT = /\.[cm]?tsx?$/u;

/**
 * Recognizes tests and declaration files, which never declare stacks.
 * @hime5 msch.deploy-entries.skipped
 */
const SKIPPED = /\.test\.|\.d\.[cm]?ts$/u;

/**
 * Recognizes a file that imports Alchemy, so only stack files are parsed.
 * @hime5 msch.deploy-entries.alchemy-import
 */
const ALCHEMY_IMPORT = /from\s+["'](?:alchemy|@alchemy\.run)(?:\/[^"']*)?["']/u;

/**
 * Recognizes a file that names a main, so only stacks with deploy entries are parsed.
 * @hime5 msch.deploy-entries.main-property
 */
const MAIN_PROPERTY = /\bmain\s*:/u;

/** Reads the key of an object property, whether written as a name or a string. */
const decodeKey = Schema.decodeUnknownOption(KeySchema);

/** Shape of a reference to Alchemy's framework site namespace. */
const SiteNamespace = Schema.Struct({
  type: Schema.Literal("Identifier"),
  name: Schema.Literal(FRAMEWORK_SITES),
});

/** Shape of a reference to a resource in the framework site namespace. */
const SiteResource = Schema.Struct({
  type: Schema.Literal("MemberExpression"),
  object: SiteNamespace,
});

/** Shape of a call that creates a framework site. */
const FrameworkSite = Schema.Struct({
  type: Schema.Literal("CallExpression"),
  callee: SiteResource,
});

/** Recognizes a call that creates a framework site. */
const decodeFrameworkSite = Schema.decodeUnknownOption(FrameworkSite);

/** Tells whether a syntax node is the main property of a resource. */
const isMainProperty = (node: Readonly<Record<string, unknown>>): boolean =>
  node["type"] === "Property" &&
  pipe(
    decodeKey(node["key"]),
    Option.exists((key) => keyName(key) === MAIN_KEY),
  );

/** Decides which syntax nodes to leave out when looking for deploy entries. */
type Skip = (node: unknown) => boolean;

/** Looks at every resource when collecting deploy entries. */
const skipNothing: Skip = () => false;

/** Leaves out framework sites, whose entries the framework builds. */
const isFrameworkSite: Skip = (node) => Option.isSome(decodeFrameworkSite(node));

/** Collects the files that main properties name under a syntax node. */
const mainTargetsIn = (skip: Skip): ((node: unknown) => readonly string[]) => {
  const visit = (node: unknown): readonly string[] => {
    if (skip(node)) {
      return [];
    }
    if (Predicate.isReadonlyObject(node) && isMainProperty(node)) {
      return pipe(
        stringsIn(node["value"]),
        Arr.head,
        Option.map(({ text }) => text),
        Option.toArray,
      );
    }
    return pipe(childrenOf(node), Arr.flatMap(visit));
  };
  return visit;
};

/** A stack file to read deploy entries from, with which resources to leave out. */
interface Declaring {
  readonly root: string;
  readonly file: string;
  readonly skip: Skip;
}

/** Reads the deploy entries one stack file names. */
const declaredIn = Effect.fn("declaredIn")(function* declaredIn({ root, file, skip }: Declaring) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(files.join(root, file));
  if (Option.isNone(text) || !ALCHEMY_IMPORT.test(text.value) || !MAIN_PROPERTY.test(text.value)) {
    return [];
  }
  const parsed = yield* Effect.promise(() => parse(file, text.value, { lang: "ts" }));
  return pipe(
    mainTargetsIn(skip)(parsed.program),
    Arr.map((target) => files.join(files.dirname(file), target)),
  );
});

/** Collects the deploy entries of every stack, leaving out the resources the skip rule names. */
const entriesOutside = Effect.fn("entriesOutside")(function* entriesOutside(
  root: string,
  skip: Skip,
) {
  const files = yield* RepositoryFiles;
  const listed = yield* files.listedFiles(root);
  const declaring = pipe(
    listed,
    Arr.filter((file) => SCRIPT.test(file) && !SKIPPED.test(file)),
  );
  const found = yield* Effect.forEach(declaring, (file) => declaredIn({ root, file, skip }), {
    concurrency: READ_CONCURRENCY,
  });
  return pipe(
    Arr.flatten(found),
    Arr.filter((file) => Arr.contains(listed, file)),
    Arr.dedupe,
  );
});

/** Collects every file an Alchemy resource deploys, so tools treat them as entry points. */
export const deployEntries = Effect.fn("deployEntries")(function* deployEntries(root: string) {
  return yield* entriesOutside(root, skipNothing);
});

/** Collects the files Alchemy bundles itself, leaving out framework sites. */
export const bundledEntries = Effect.fn("bundledEntries")(function* bundledEntries(root: string) {
  return yield* entriesOutside(root, isFrameworkSite);
});
