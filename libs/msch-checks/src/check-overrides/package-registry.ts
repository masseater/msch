import { PNPM_WORKSPACE_FILE } from "@r_masseater/glossary";
import { INSTALL_REGISTRY, PUBLIC_REGISTRY } from "@r_masseater/msch-vocabulary";
import { withTrailingSlash } from "@r_masseater/msch-workspace/registries";
import { listedFiles, scanText } from "@r_masseater/msch-workspace/scanned-files";
import { positionOf } from "@r_masseater/msch-workspace/text-position";
import { workspaceManifest } from "@r_masseater/msch-workspace/workspace";
import { baseName } from "@r_masseater/quinvaro";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Schema, String as Str, pipe } from "effect";

type Listed = Parameters<typeof scanText>[0][number];

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.package-registry.rule */
const RULE: RuleName = "package-registry";

/** @hime5 msch.package-registry.npmrc */
const NPMRC = ".npmrc";

/** @hime5 msch.package-registry.registry-prefix */
const REGISTRY_PREFIX = "registry:";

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
  let offset = START;
  for (const line of Str.split("\n")(source)) {
    if (Str.startsWith(REGISTRY_PREFIX)(line)) {
      return offset;
    }
    offset += line.length + ONE;
  }
  return START;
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

const npmrcProblems = (entry: Listed, source: string): readonly Problem[] => {
  const problems: Problem[] = [];
  let offset = START;
  for (const line of Str.split("\n")(source)) {
    const trimmed = Str.trim(line);
    const token = npmrcRegistryValue(trimmed);
    if (Option.isSome(token) && !isRequired(token.value)) {
      problems.push({
        file: entry.file,
        ...positionOf(source)(offset),
        rule: RULE,
        message: `${REASON} This .npmrc overrides it with \`${trimmed}\`. Remove the line.`,
      });
    }
    offset += line.length + ONE;
  }
  return problems;
};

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
      Arr.filter(({ name }) => baseName(name) === NPMRC),
    ),
    npmrcProblems,
  );
  const workspace = yield* checkWorkspace(root);
  return [...workspace, ...overrides];
});
