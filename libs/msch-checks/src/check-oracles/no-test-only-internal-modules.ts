import { literalOf, nestedValues } from "@r_masseater/msch-workspace/workspace";
import { toPosix } from "@r_masseater/quinvaro";
import { problemInFile } from "@r_masseater/repo-kit/problem";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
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
import { commandFilesIn } from "#/check-repository-layout/index.ts";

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
import { readSubpathImports, stripLeadingDotSlash } from "./subpath-imports.ts";

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.no-test-only-internal-modules.rule */
const RULE: RuleName = "no-test-only-internal-modules";

/** @hime5 msch.no-test-only-internal-modules.read-concurrency */
const READ_CONCURRENCY = 16;

/** @hime5 msch.no-test-only-internal-modules.config-entry-paths */
const CONFIG_ENTRY_PATHS: readonly (readonly [string, string])[] = [
  ["fallow", "entry"],
  ["fallow", "dynamicallyLoaded"],
  ["lib", "entry"],
  ["rollupOptions", "input"],
];

/** @hime5 msch.no-test-only-internal-modules.edge-context */
interface EdgeContext {
  readonly root: string;
  readonly directory: string;
  readonly subpathImports: readonly (readonly [string, string])[];
  readonly productionSet: ReadonlySet<string>;
}

/** @hime5 msch.no-test-only-internal-modules.oracle-context */
interface OracleContext {
  readonly root: string;
  readonly workspace: OracleWorkspace;
  readonly started: readonly string[];
}

/** @hime5 msch.no-test-only-internal-modules.entry-context */
interface EntryContext extends OracleContext {
  readonly extraEntries: readonly string[];
  readonly productionSet: ReadonlySet<string>;
}

/** @hime5 msch.no-test-only-internal-modules.empty-targets */
const EMPTY_TARGETS: readonly string[] = [];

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

const parseEdgesFor = Effect.fn(function* parseEdgesFor(context: EdgeContext, relFile: string) {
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

const declaredEntriesOf = Effect.fn(function* declaredEntriesOf({
  root,
  workspace,
  started,
  extraEntries,
  productionSet,
}: EntryContext) {
  const publicFiles = yield* publicEntryFiles(
    root,
    workspace.directory,
    Option.some(workspace.program),
  );
  const commands = yield* commandFilesIn(root, workspace.directory);
  const fromPublic = pipe(
    [...publicFiles, ...started],
    Arr.map((entry) => stripWorkspacePrefix(workspace.directory, entry)),
    Arr.getSomes,
  );
  const fromConfig = configEntryStrings(workspace.program);
  const candidates = Arr.dedupe([...fromPublic, ...extraEntries, ...fromConfig, ...commands]);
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

const productionFilesOf = Effect.fn(function* productionFilesOf(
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

const reachableFilesOf = Effect.fn(function* reachableFilesOf(
  { root, workspace, started }: OracleContext,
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
    started,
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

export const checkNoTestOnlyInternalModules = Effect.fn(function* checkNoTestOnlyInternalModules(
  context: OracleContext,
) {
  const { root, workspace } = context;
  const files = yield* RepositoryFiles;
  const productionFiles = yield* productionFilesOf(root, workspace);
  const reachable = yield* reachableFilesOf(context, productionFiles);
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
});
