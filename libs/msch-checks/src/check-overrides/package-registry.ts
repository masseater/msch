import { PNPM_WORKSPACE_FILE } from "@r_masseater/glossary";
import { INSTALL_REGISTRY, PUBLIC_REGISTRY } from "@r_masseater/msch-vocabulary";
import { withTrailingSlash } from "@r_masseater/msch-workspace/registries";
import { listedFiles, scanText } from "@r_masseater/msch-workspace/scanned-files";
import { positionOf } from "@r_masseater/msch-workspace/text-position";
import { workspaceManifest } from "@r_masseater/msch-workspace/workspace";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Schema, String as Str, pipe } from "effect";
import { isMap, isScalar, parseDocument } from "yaml";

type Listed = Parameters<typeof scanText>[0][number];

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.package-registry.rule */
const RULE: RuleName = "package-registry";

/** @hime5 msch.package-registry.npmrc */
const NPMRC = ".npmrc";

/** @hime5 msch.package-registry.registry-key */
const REGISTRY_KEY = "registry";

/** @hime5 msch.package-registry.start */
const START = 0;

/** @hime5 msch.package-registry.one */
const ONE = 1;

/** @hime5 msch.package-registry.reason */
const REASON = `Installs go through Takumi Guard (${INSTALL_REGISTRY}), which blocks known-malicious packages before they are installed.`;

const decodeRegistry = Schema.decodeUnknownOption(
  Schema.Struct({ registry: Schema.optional(Schema.String) }),
);

const registryOf = (manifest: unknown): Option.Option<string> =>
  pipe(
    decodeRegistry(manifest),
    Option.flatMap(({ registry }) => Option.fromUndefinedOr(registry)),
  );

const isRequired = (found: string): boolean => withTrailingSlash(found) === INSTALL_REGISTRY;

const workspaceRegistryOffset = (source: string): number => {
  const { contents } = parseDocument(source);
  if (!isMap(contents)) {
    return START;
  }
  return pipe(
    contents.items,
    Arr.findFirst(({ key }) => isScalar(key) && key.value === REGISTRY_KEY),
    Option.flatMap(({ key }) =>
      Option.liftPredicate(key, isScalar).pipe(
        Option.flatMap(({ range }) => Option.fromNullishOr(range)),
        Option.flatMap(Arr.head),
      ),
    ),
    Option.getOrElse(() => START),
  );
};

const workspaceProblem = (
  { file, source }: { readonly file: string; readonly source: string },
  registry: Option.Option<string>,
): Problem => ({
  file,
  ...positionOf(source)(workspaceRegistryOffset(source)),
  rule: RULE,
  message: Option.match(registry, {
    onNone: () => `${REASON} Set \`registry: ${INSTALL_REGISTRY}\` in ${PNPM_WORKSPACE_FILE}.`,
    onSome: (value) => `${REASON} \`registry\` is ${value}. Set it to ${INSTALL_REGISTRY}.`,
  }),
});

const npmrcRegistryValue = (trimmed: string): Option.Option<string> => {
  const equals = Str.indexOf("=")(trimmed);
  if (Option.isNone(equals)) {
    return Option.none();
  }
  const key = Str.trim(Str.slice(START, equals.value)(trimmed));
  if (key !== REGISTRY_KEY) {
    return Option.none();
  }
  const value = Str.trim(Str.slice(equals.value + ONE)(trimmed));
  return Option.some(Arr.headNonEmpty(Str.split(" ")(value)));
};

const lineEndOf = (source: string, offset: number): number =>
  Option.match(Str.indexOf("\n")(Str.slice(offset)(source)), {
    onNone: () => source.length,
    onSome: (relative) => offset + relative,
  });

const npmrcProblemAt = (entry: Listed, source: string, offset: number): Option.Option<Problem> => {
  const end = lineEndOf(source, offset);
  const trimmed = Str.trim(Str.slice(offset, end)(source));
  const token = npmrcRegistryValue(trimmed);
  return pipe(
    Option.liftPredicate(token, (found) => Option.isSome(found) && !isRequired(found.value)),
    Option.map((): Problem => ({
      file: entry.file,
      ...positionOf(source)(offset),
      rule: RULE,
      message: `${REASON} This .npmrc overrides it with \`${trimmed}\`. Remove the line.`,
    })),
  );
};

const npmrcProblems = (entry: Listed, source: string): readonly Problem[] => {
  const problems: Problem[] = [];
  let offset = START;
  while (offset < source.length) {
    problems.push(...Option.toArray(npmrcProblemAt(entry, source, offset)));
    offset = lineEndOf(source, offset) + ONE;
  }
  return problems;
};

const isNpmrc = (name: string): boolean => name === NPMRC || Str.endsWith(`/${NPMRC}`)(name);

const checkWorkspace = Effect.fn(function* checkWorkspace(root: string) {
  const files = yield* RepositoryFiles;
  const manifest = yield* workspaceManifest(root);
  const registry = pipe(manifest, Option.flatMap(registryOf));
  const guarded = registry.pipe(
    Option.getOrElse(() => PUBLIC_REGISTRY),
    isRequired,
  );
  if (Option.isNone(manifest) || guarded) {
    return [];
  }
  const file = files.join(root, PNPM_WORKSPACE_FILE);
  const read = yield* files.readFile(file);
  const source = Option.getOrElse(read, () => "");
  return [workspaceProblem({ file, source }, registry)];
});

/** @internal */
export const checkPackageRegistry = Effect.fn(function* checkPackageRegistry(root: string) {
  const listed = yield* listedFiles(root);
  const overrides = yield* scanText(
    pipe(
      listed,
      Arr.filter(({ name }) => isNpmrc(name)),
    ),
    npmrcProblems,
  );
  const workspace = yield* checkWorkspace(root);
  return [...workspace, ...overrides];
});
