import { PACKAGE_JSON_FILE } from "@r_masseater/node-repo/kestrion";
import { decodePackageJson } from "@r_masseater/node-repo/kestrion/npm";
import { toPosix } from "@r_masseater/quinvaro/path";
import { problemInFile } from "@r_masseater/repo-kit/problem";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import {
  Array as Arr,
  Effect,
  Option,
  Predicate,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";

import { publicEntryFiles } from "#/build-workspace-settings/index.ts";
import { literalOf, nestedValues, recordedEntries } from "#/workspace/index.ts";

import {
  collectImportSpecifiers,
  computeReachable,
  matchProductionFile,
  resolveSpecifier,
} from "./module-graph.ts";
import {
  filterUnprovenancedFiles,
  isDeclarationFile,
  isScriptFile,
  isTestFile,
  parseProgram,
} from "./oracle-workspaces.ts";
import type { OracleWorkspace } from "./oracle-workspaces.ts";

/** @hime5 msch.no-test-only-internal-modules.rule */
const RULE: RuleName = "no-test-only-internal-modules";

/** @hime5 msch.no-test-only-internal-modules.read-concurrency */
const READ_CONCURRENCY = 16;

/** @hime5 msch.no-test-only-internal-modules.start */
const START = 0;

/** @hime5 msch.no-test-only-internal-modules.wildcard-length */
const WILDCARD_LENGTH = 1;

/** @hime5 msch.no-test-only-internal-modules.dot-slash */
const DOT_SLASH = "./";

/** @hime5 msch.no-test-only-internal-modules.config-entry-paths */
const CONFIG_ENTRY_PATHS: readonly (readonly [string, string])[] = [
  ["fallow", "entry"],
  ["fallow", "dynamicallyLoaded"],
  ["lib", "entry"],
  ["rollupOptions", "input"],
];

/** @hime5 msch.no-test-only-internal-modules.subpath-imports */
interface SubpathManifest {
  readonly imports: readonly (readonly [string, string])[];
  readonly extraEntries: readonly string[];
}

/** @hime5 msch.no-test-only-internal-modules.edge-context */
interface EdgeContext {
  readonly root: string;
  readonly directory: string;
  readonly subpathImports: readonly (readonly [string, string])[];
  readonly productionSet: ReadonlySet<string>;
}

/** @hime5 msch.no-test-only-internal-modules.entry-context */
interface EntryContext {
  readonly root: string;
  readonly workspace: OracleWorkspace;
  readonly extraEntries: readonly string[];
  readonly productionSet: ReadonlySet<string>;
}

/** @hime5 msch.no-test-only-internal-modules.empty-imports */
const EMPTY_IMPORTS: readonly (readonly [string, string])[] = [];

/** @hime5 msch.no-test-only-internal-modules.empty-manifest */
const EMPTY_MANIFEST: SubpathManifest = { imports: EMPTY_IMPORTS, extraEntries: [] };

/** @hime5 msch.no-test-only-internal-modules.empty-targets */
const EMPTY_TARGETS: readonly string[] = [];

const stripLeadingDotSlash = (value: string): string => {
  const posix = toPosix(value);
  if (Str.startsWith(DOT_SLASH)(posix)) {
    return Str.slice(DOT_SLASH.length)(posix);
  }
  return posix;
};

const stripWorkspacePrefix = (directory: string, fullRel: string): Option.Option<string> => {
  const prefix = `${toPosix(directory)}/`;
  const posix = toPosix(fullRel);
  if (Str.startsWith(prefix)(posix)) {
    return Option.some(Str.slice(prefix.length)(posix));
  }
  return Option.none();
};

const extractStringsFromLiteral = (value: unknown): readonly string[] => {
  if (Predicate.isString(value)) {
    return [value];
  }
  if (Arr.isArray(value)) {
    return pipe(value, Arr.flatMap(extractStringsFromLiteral));
  }
  if (Predicate.isReadonlyObject(value)) {
    return pipe(Rec.values(value), Arr.flatMap(extractStringsFromLiteral));
  }
  return [];
};

const configEntryStrings = (program: unknown): readonly string[] =>
  pipe(
    CONFIG_ENTRY_PATHS,
    Arr.flatMap((path) => nestedValues(path)(program)),
    Arr.flatMap((node) => Option.toArray(literalOf(node))),
    Arr.flatMap(extractStringsFromLiteral),
    Arr.map(stripLeadingDotSlash),
  );

const parseWildcardImport = ([pattern, target]: readonly [string, unknown]): Option.Option<
  readonly [string, string]
> => {
  if (!Predicate.isString(target) || !Str.endsWith("*")(pattern) || !Str.endsWith("*")(target)) {
    return Option.none();
  }
  const keyPrefix = Str.slice(START, pattern.length - WILDCARD_LENGTH)(pattern);
  const targetPrefix = stripLeadingDotSlash(
    Str.slice(START, target.length - WILDCARD_LENGTH)(target),
  );
  return Option.some([keyPrefix, targetPrefix] as const);
};

const parseSubpathMap = (rawImports: unknown): readonly (readonly [string, string])[] => {
  if (!Predicate.isReadonlyObject(rawImports)) {
    return EMPTY_IMPORTS;
  }
  return pipe(Rec.toEntries(rawImports), Arr.map(parseWildcardImport), Arr.getSomes);
};

const readSubpathImports = Effect.fn("readSubpathImports")(function* readSubpathImports(
  root: string,
  directory: string,
) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(files.join(root, directory, PACKAGE_JSON_FILE));
  const parsed = pipe(text, Option.flatMap(decodePackageJson));
  if (Option.isNone(parsed)) {
    return EMPTY_MANIFEST;
  }
  const { main, imports: rawImports } = parsed.value;
  const extraEntries = pipe(
    Option.fromNullishOr(main),
    Option.filter(Predicate.isString),
    Option.map(stripLeadingDotSlash),
    Option.toArray,
  );
  return { imports: parseSubpathMap(rawImports), extraEntries };
});

const parseEdgesFor = Effect.fn("parseEdgesFor")(function* parseEdgesFor(
  context: EdgeContext,
  relFile: string,
) {
  const files = yield* RepositoryFiles;
  const absFile = files.join(context.root, context.directory, relFile);
  const text = yield* files.readFile(absFile);
  if (Option.isNone(text)) {
    return [relFile, EMPTY_TARGETS] as const;
  }
  const program = yield* parseProgram(absFile, text.value);
  if (Option.isNone(program)) {
    return [relFile, EMPTY_TARGETS] as const;
  }
  const targets = pipe(
    collectImportSpecifiers(program.value),
    Arr.map((specifier) =>
      resolveSpecifier({
        fromFile: relFile,
        specifier,
        subpathImports: context.subpathImports,
        productionSet: context.productionSet,
      }),
    ),
    Arr.getSomes,
    Arr.dedupe,
  );
  return [relFile, targets] as const;
});

const declaredEntriesOf = Effect.fn("declaredEntriesOf")(function* declaredEntriesOf({
  root,
  workspace,
  extraEntries,
  productionSet,
}: EntryContext) {
  const publicFiles = yield* publicEntryFiles(
    root,
    workspace.directory,
    Option.some(workspace.program),
  );
  const recorded = yield* recordedEntries(root);
  const fromPublic = pipe(
    [...publicFiles, ...recorded.deploy, ...recorded.site],
    Arr.map((entry) => stripWorkspacePrefix(workspace.directory, entry)),
    Arr.getSomes,
  );
  const fromConfig = configEntryStrings(workspace.program);
  const candidates = pipe([...fromPublic, ...extraEntries, ...fromConfig], Arr.dedupe);
  const inSrc = pipe(
    candidates,
    Arr.map((candidate) => matchProductionFile(candidate, productionSet)),
    Arr.getSomes,
  );
  const external = pipe(
    candidates,
    Arr.filter((candidate) => Option.isNone(matchProductionFile(candidate, productionSet))),
    Arr.filter(isScriptFile),
  );
  return { inSrc: Arr.dedupe(inSrc), external: Arr.dedupe(external) };
});

const productionFilesOf = Effect.fn("productionFilesOf")(function* productionFilesOf(
  root: string,
  workspace: OracleWorkspace,
) {
  return yield* filterUnprovenancedFiles(
    root,
    workspace.directory,
    pipe(
      workspace.srcFiles,
      Arr.filter(
        (relPath) => isScriptFile(relPath) && !isTestFile(relPath) && !isDeclarationFile(relPath),
      ),
    ),
  );
});

const reachableFilesOf = Effect.fn("reachableFilesOf")(function* reachableFilesOf(
  root: string,
  workspace: OracleWorkspace,
  productionFiles: readonly string[],
) {
  const productionSet = new Set(productionFiles);
  const { imports: subpathImports, extraEntries } = yield* readSubpathImports(
    root,
    workspace.directory,
  );
  const { inSrc, external } = yield* declaredEntriesOf({
    root,
    workspace,
    extraEntries,
    productionSet,
  });
  const edgeContext: EdgeContext = {
    root,
    directory: workspace.directory,
    subpathImports,
    productionSet,
  };
  const edges = yield* Effect.forEach(
    Arr.dedupe([...productionFiles, ...external]),
    (relFile) => parseEdgesFor(edgeContext, relFile),
    { concurrency: READ_CONCURRENCY },
  );
  return computeReachable(
    Arr.dedupe([...inSrc, ...external]),
    new Map<string, readonly string[]>(edges),
  );
});

export const checkNoTestOnlyInternalModules = Effect.fn("checkNoTestOnlyInternalModules")(
  function* checkNoTestOnlyInternalModules(root: string, workspace: OracleWorkspace) {
    const files = yield* RepositoryFiles;
    const productionFiles = yield* productionFilesOf(root, workspace);
    const reachable = yield* reachableFilesOf(root, workspace, productionFiles);
    return pipe(
      productionFiles,
      Arr.filter((relFile) => !reachable.has(relFile)),
      Arr.map((relFile): Problem =>
        problemInFile(RULE)(
          files.join(root, workspace.directory, relFile),
          `${relFile} is not reachable from any declared public entry of ${workspace.directory}. Remove test-only internal modules or expose shared helpers through a public entry.`,
        ),
      ),
    );
  },
);
