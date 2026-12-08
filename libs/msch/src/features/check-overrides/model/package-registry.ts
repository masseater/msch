import { groupOf } from "@r_masseater/node-repo/text";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Schema, String as Str, pipe } from "effect";

import { INSTALL_REGISTRY, PUBLIC_REGISTRY, withTrailingSlash } from "#/shared/lib/registries.ts";
import { listedFiles, scanText } from "#/shared/lib/scanned-files.ts";
import type { Listed } from "#/shared/lib/scanned-files.ts";
import { positionOf } from "#/shared/lib/text-position.ts";
import { workspaceManifest } from "#/shared/workspace/index.ts";

/**
 * Name reported for installs that bypass the guarded registry.
 * @hime5 msch.package-registry.rule
 */
const RULE: RuleName = "package-registry";

/**
 * pnpm workspace file where the registry must be set.
 * @hime5 msch.package-registry.workspace-file
 */
const WORKSPACE_FILE = "pnpm-workspace.yaml";

/**
 * Matches npmrc files at any depth, which can override the registry.
 * @hime5 msch.package-registry.npmrc
 */
const NPMRC = /(?:^|\/)\.npmrc$/u;

/**
 * Finds the registry line in the workspace file to place the report.
 * @hime5 msch.package-registry.workspace-registry
 */
const WORKSPACE_REGISTRY = /^registry:/mu;

/**
 * Finds every registry assignment in an npmrc and captures its value.
 * @hime5 msch.package-registry.npmrc-registry
 */
const NPMRC_REGISTRY = /^[ \t]*registry[ \t]*=[ \t]*(?<value>\S*)/gmu;

/**
 * Offset used when no line is found, and index of the whole match.
 * @hime5 msch.package-registry.start
 */
const START = 0;

/**
 * Explanation shared by every report: installs go through Takumi Guard, which blocks
 * known-malicious packages.
 * @hime5 msch.package-registry.reason
 */
const REASON = `Installs go through Takumi Guard (${INSTALL_REGISTRY}), which blocks known-malicious packages before they are installed.`;

/** Reads the optional registry field of a workspace manifest. */
const decodeRegistry = Schema.decodeUnknownOption(
  Schema.Struct({ registry: Schema.optional(Schema.String) }),
);

/** Gives the registry a workspace manifest sets, if any. */
const registryOf = (manifest: unknown): Option.Option<string> =>
  pipe(
    decodeRegistry(manifest),
    Option.flatMap(({ registry }) => Option.fromUndefinedOr(registry)),
  );

/** Tells whether a registry URL is the guarded install registry. */
const isRequired = (found: string): boolean => withTrailingSlash(found) === INSTALL_REGISTRY;

/** Gives where a regex match starts, or the start of the file when nothing matched. */
const offsetIn = (found: RegExpExecArray | null): number =>
  pipe(
    Option.fromNullishOr(found),
    Option.map(({ index }) => index),
    Option.getOrElse(() => START),
  );

/** Reports a workspace file whose registry is missing or points elsewhere. */
const workspaceProblem = (
  { file, source }: { readonly file: string; readonly source: string },
  registry: Option.Option<string>,
): Problem => ({
  file,
  ...positionOf(source)(offsetIn(WORKSPACE_REGISTRY.exec(source))),
  rule: RULE,
  message: Option.match(registry, {
    onNone: () => `${REASON} Set \`registry: ${INSTALL_REGISTRY}\` in ${WORKSPACE_FILE}.`,
    onSome: (value) => `${REASON} \`registry\` is ${value}. Set it to ${INSTALL_REGISTRY}.`,
  }),
});

/** Reports every npmrc line that sets a registry other than the guarded one. */
const npmrcProblems = (entry: Listed, source: string): readonly Problem[] =>
  pipe(
    Arr.fromIterable(Str.matchAll(NPMRC_REGISTRY)(source)),
    Arr.filter((found) => !Option.exists(groupOf("value")(found), isRequired)),
    Arr.map((found) => ({
      file: entry.file,
      ...positionOf(source)(found.index ?? START),
      rule: RULE,
      message: `${REASON} This .npmrc overrides it with \`${Str.trim(found[START])}\`. Remove the line.`,
    })),
  );

/** Checks that the pnpm workspace file routes installs through the guarded registry. */
const checkWorkspace = Effect.fn("checkWorkspace")(function* checkWorkspace(root: string) {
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
  const file = files.join(root, WORKSPACE_FILE);
  const read = yield* files.readFile(file);
  const source = Option.getOrElse(read, () => "");
  return [workspaceProblem({ file, source }, registry)];
});

/**
 * Finds every place in a repository that lets installs skip the malicious-package guard.
 * @internal
 */
export const checkPackageRegistry = Effect.fn("checkPackageRegistry")(
  function* checkPackageRegistry(root: string) {
    const listed = yield* listedFiles(root);
    const overrides = yield* scanText(
      pipe(
        listed,
        Arr.filter(({ name }) => NPMRC.test(name)),
      ),
      npmrcProblems,
    );
    const workspace = yield* checkWorkspace(root);
    return [...workspace, ...overrides];
  },
);
