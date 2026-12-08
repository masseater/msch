import { PACKAGE_JSON_FILE } from "@r_masseater/node-repo/kestrion";
import { decodePackageJson } from "@r_masseater/node-repo/kestrion/npm";
import { findWorkspaceProjects } from "@r_masseater/node-repo/kestrion/pnpm";
import type { Project } from "@r_masseater/node-repo/kestrion/pnpm";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Order, Predicate, String as Str, pipe } from "effect";

import { workspaceManifest } from "./workspace-manifest.ts";

/**
 * Directory of the root package relative to the repository.
 * @hime5 msch.workspace-projects.root-directory
 */
const ROOT_DIRECTORY = "";

/** A workspace package with what its manifest says about it and whether it is published. */
export interface WorkspaceProject {
  readonly directory: string;
  readonly packageName: Option.Option<string>;
  readonly description: Option.Option<string>;
  readonly published: boolean;
  readonly keywords: readonly string[];
  readonly files: Option.Option<readonly string[]>;
}

/** Orders workspaces by directory, so output is stable. */
const byDirectory = Order.mapInput(Str.Order, ({ directory }: WorkspaceProject) => directory);

/**
 * Finds the workspace packages matching the workspace patterns, or none when they cannot be read.
 */
const projectsMatching = (
  root: string,
  patterns: readonly string[],
): Effect.Effect<readonly Project[]> =>
  findWorkspaceProjects(root, patterns).pipe(Effect.orElseSucceed((): readonly Project[] => []));

/** Reads the workspace patterns of the repository. */
const workspacePatterns = Effect.fn("workspacePatterns")(function* workspacePatterns(root: string) {
  const manifest = yield* workspaceManifest(root);
  return pipe(
    manifest,
    Option.flatMap(({ packages }) => Option.fromNullishOr(packages)),
    Option.getOrElse((): readonly string[] => []),
  );
});

/**
 * Lists the workspace packages of the repository with their manifest details.
 * @internal
 */
export const workspaceProjects = Effect.fn("workspaceProjects")(function* workspaceProjects(
  root: string,
) {
  const files = yield* RepositoryFiles;
  const patterns = yield* workspacePatterns(root);
  if (!Arr.isReadonlyArrayNonEmpty(patterns)) {
    return [];
  }
  const projects = yield* projectsMatching(root, patterns);
  const found = pipe(
    projects,
    Arr.map(({ rootDir, manifest: own }): WorkspaceProject => ({
      directory: files.relative(root, rootDir),
      packageName: Option.fromUndefinedOr(own.name),
      description: Option.filter(Option.fromUndefinedOr(own.description), Str.isNonEmpty),
      published: own.private !== true,
      keywords: Option.getOrElse(Option.fromUndefinedOr(own.keywords), () => []),
      files: Option.fromUndefinedOr(own.files),
    })),
    Arr.filter(({ directory }) => Str.isNonEmpty(directory)),
  );
  return Arr.sort(found, byDirectory);
});

/**
 * Lists the directories of the workspace packages.
 * @internal
 */
export const workspaceDirectories = Effect.fn("workspaceDirectories")(
  function* workspaceDirectories(root: string) {
    const projects = yield* workspaceProjects(root);
    return pipe(
      projects,
      Arr.map(({ directory }) => directory),
    );
  },
);

/** Reads the root package, if it has a name. */
const rootProject = Effect.fn("rootProject")(function* rootProject(root: string) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(files.join(root, PACKAGE_JSON_FILE));
  return pipe(
    text,
    Option.flatMap(decodePackageJson),
    Option.filter((own) => Predicate.isNotUndefined(own.name)),
    Option.map((own): WorkspaceProject => ({
      directory: ROOT_DIRECTORY,
      packageName: Option.fromUndefinedOr(own.name),
      description: Option.filter(Option.fromUndefinedOr(own.description), Str.isNonEmpty),
      published: own.private !== true,
      keywords: own.keywords ?? [],
      files: Option.fromUndefinedOr(own.files),
    })),
  );
});

/**
 * Lists the root and workspace packages that are published.
 * @internal
 */
export const publishedProjects = Effect.fn("publishedProjects")(function* publishedProjects(
  root: string,
) {
  const [own, members] = yield* Effect.all([rootProject(root), workspaceProjects(root)], {
    concurrency: "unbounded",
  });
  return pipe(
    Option.toArray(own),
    Arr.appendAll(members),
    Arr.filter(({ published }) => published),
  );
});

/**
 * Prefix of a workspace pattern that excludes directories.
 * @hime5 msch.workspace-projects.negation
 */
const NEGATION = "!";

/**
 * How many workspace patterns are matched at once.
 * @hime5 msch.workspace-projects.match-concurrency
 */
const MATCH_CONCURRENCY = 8;

/**
 * Lists the workspace patterns that match no package, which are left over.
 * @internal
 */
export const unmatchedWorkspacePatterns = Effect.fn("unmatchedWorkspacePatterns")(
  function* unmatchedWorkspacePatterns(root: string) {
    const listed = yield* workspacePatterns(root);
    const patterns = pipe(
      listed,
      Arr.filter((pattern) => !Str.startsWith(NEGATION)(pattern)),
    );
    const matched = yield* Effect.forEach(
      patterns,
      (pattern) =>
        projectsMatching(root, [pattern]).pipe(
          Effect.map((projects) => ({ pattern, matches: Arr.isReadonlyArrayNonEmpty(projects) })),
        ),
      { concurrency: MATCH_CONCURRENCY },
    );
    return pipe(
      matched,
      Arr.filter(({ matches }) => !matches),
      Arr.map(({ pattern }) => pattern),
    );
  },
);
