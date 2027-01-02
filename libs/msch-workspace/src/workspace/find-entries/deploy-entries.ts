import { DECLARATION_EXTENSIONS, SCRIPT_EXTENSION } from "@r_masseater/glossary";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Schema, String as Str, pipe } from "effect";
import { extname } from "pathe";

import { parseScript } from "#/parse-script/index.ts";
import { childrenOf, isPropertyNamed, stringsIn } from "#/workspace/config-literal.ts";

/** @hime5 msch.deploy-entries.main-key */
const MAIN_KEY = "main";

/** @hime5 msch.deploy-entries.framework-sites */
const FRAMEWORK_SITES = "Website";

/** @hime5 msch.deploy-entries.read-concurrency */
const READ_CONCURRENCY = 16;

/** @hime5 msch.deploy-entries.script-extensions */
const SCRIPT_EXTENSIONS: ReadonlySet<string> = new Set([
  SCRIPT_EXTENSION.ts,
  SCRIPT_EXTENSION.tsx,
  SCRIPT_EXTENSION.mts,
  SCRIPT_EXTENSION.cts,
]);

/** @hime5 msch.deploy-entries.alchemy-import */
const ALCHEMY_PACKAGES: readonly string[] = ["alchemy", "@alchemy.run"];

const isAlchemyModule = (specifier: string): boolean =>
  pipe(
    ALCHEMY_PACKAGES,
    Arr.some((pkg) => specifier === pkg || Str.startsWith(`${pkg}/`)(specifier)),
  );

/** @internal */
export const isSkipped = (file: string): boolean =>
  Str.includes(".test.")(file) ||
  pipe(
    DECLARATION_EXTENSIONS,
    Arr.some((extension) => Str.endsWith(extension)(file)),
  );

/** @hime5 msch.deploy-entries.site-namespace */
const SiteNamespace = Schema.Struct({
  type: Schema.Literal("Identifier"),
  name: Schema.Literal(FRAMEWORK_SITES),
});

/** @hime5 msch.deploy-entries.site-resource */
const SiteResource = Schema.Struct({
  type: Schema.Literal("MemberExpression"),
  object: SiteNamespace,
});

/** @hime5 msch.deploy-entries.framework-site */
const FrameworkSite = Schema.Struct({
  type: Schema.Literal("CallExpression"),
  callee: SiteResource,
});

const decodeFrameworkSite = Schema.decodeUnknownOption(FrameworkSite);

const isMainProperty = isPropertyNamed([MAIN_KEY]);

/** @hime5 msch.deploy-entries.skip */
type Skip = (node: unknown) => boolean;

const skipNothing: Skip = () => false;

const isFrameworkSite: Skip = (node) => Option.isSome(decodeFrameworkSite(node));

const mainTargetsIn = (skip: Skip): ((node: unknown) => readonly string[]) => {
  const visit = (node: unknown): readonly string[] => {
    if (skip(node)) {
      return [];
    }
    if (isMainProperty(node)) {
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

/** @hime5 msch.deploy-entries.declaring */
interface Declaring {
  readonly root: string;
  readonly file: string;
  readonly skip: Skip;
}

const declaredIn = Effect.fn(function* declaredIn({ root, file, skip }: Declaring) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(files.join(root, file));
  if (
    Option.isNone(text) ||
    !Str.includes("alchemy")(text.value) ||
    !Str.includes(MAIN_KEY)(text.value)
  ) {
    return [];
  }
  const parsed = yield* parseScript(file, text.value).pipe(Effect.orDie);
  const importsAlchemy = pipe(
    parsed.module.staticImports,
    Arr.some((entry) => isAlchemyModule(entry.moduleRequest.value)),
  );
  if (!importsAlchemy) {
    return [];
  }
  return pipe(
    mainTargetsIn(skip)(parsed.program),
    Arr.map((target) => files.join(files.dirname(file), target)),
  );
});

/** @internal */
export const scriptFilesIn = Effect.fn(function* scriptFilesIn(root: string) {
  const files = yield* RepositoryFiles;
  const listed = yield* files.listedFiles(root);
  return pipe(
    listed,
    Arr.filter((file) => SCRIPT_EXTENSIONS.has(extname(file)) && !isSkipped(file)),
  );
});

const entriesOutside = Effect.fn(function* entriesOutside(root: string, skip: Skip) {
  const files = yield* RepositoryFiles;
  const listed = yield* files.listedFiles(root);
  const declaring = yield* scriptFilesIn(root);
  const found = yield* Effect.forEach(declaring, (file) => declaredIn({ root, file, skip }), {
    concurrency: READ_CONCURRENCY,
  });
  return pipe(
    Arr.flatten(found),
    Arr.filter((file) => Arr.contains(listed, file)),
    Arr.dedupe,
  );
});

export const deployEntries = Effect.fn(function* deployEntries(root: string) {
  return yield* entriesOutside(root, skipNothing);
});

export const bundledEntries = Effect.fn(function* bundledEntries(root: string) {
  return yield* entriesOutside(root, isFrameworkSite);
});
