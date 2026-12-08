import { defineRule } from "@r_masseater/fu4";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

import { existsAt, isDirectoryAt, isIgnored, staticPrefix } from "#/shared/lib/path-existence.ts";

import { inRepository } from "./repository-services.ts";
import { ACTION_DEFINITIONS, producedPaths, workflowReferences } from "./workflow-references.ts";
import type { ReferenceKind, WorkflowReference } from "./workflow-references.ts";

/**
 * Path segment separator used to build and compare repository paths.
 * @hime5 msch.workflow-path.separator
 */
const SEPARATOR = "/";

/**
 * What each kind of workflow reference should point at, worded for the finding.
 * @hime5 msch.workflow-path.expected
 */
const EXPECTED: Readonly<Record<ReferenceKind, string>> = {
  action: "a directory with action.yml",
  directory: "a directory",
  file: "a file",
  glob: "a pattern that matches a tracked file",
  script: "a file",
};

/** Checks in the repository whether a referenced path exists as its kind requires. */
type Resolver = (root: string, path: string) => Effect.Effect<boolean, never, RepositoryFiles>;

/** Tells whether any tracked file matches the given git pathspecs. */
const matchesAny = Effect.fn("matchesAny")(function* matchesAny(
  root: string,
  pathspecs: readonly string[],
) {
  const files = yield* RepositoryFiles;
  const matched = yield* files.matchingFiles(root, pathspecs);
  return Arr.isReadonlyArrayNonEmpty(matched);
});

/** Tells whether a glob reference matches a tracked file. */
const matchesGlob: Resolver = (root, path) => matchesAny(root, [`:(glob)${path}`]);

/** Tells whether a directory holds an action definition file. */
const hasAction: Resolver = Effect.fn("hasAction")(function* hasAction(root: string, path: string) {
  const found = yield* Effect.forEach(
    ACTION_DEFINITIONS,
    (name) => existsAt(root, `${path}${SEPARATOR}${name}`),
    { concurrency: 1 },
  );
  return pipe(found, Arr.some(Boolean));
});

/** Glob that finds a script path from one segment onward anywhere in the repository. */
const suffixAt =
  (segments: readonly string[]) =>
  (index: number): string =>
    `:(glob)**/${pipe(segments, Arr.drop(index), Arr.join(SEPARATOR))}`;

/**
 * Tells whether a script exists at its path or under any directory that ends with its trailing
 * segments, since steps may run from a working directory.
 */
const findsScript: Resolver = Effect.fn("findsScript")(function* findsScript(
  root: string,
  path: string,
) {
  if (yield* existsAt(root, path)) {
    return true;
  }
  const segments = Str.split(path, SEPARATOR);
  return yield* matchesAny(root, Arr.makeBy(segments.length, suffixAt(segments)));
});

/**
 * Existence check used for each kind of workflow reference.
 * @hime5 msch.workflow-path.resolvers
 */
const RESOLVERS: Readonly<Record<ReferenceKind, Resolver>> = {
  action: hasAction,
  directory: isDirectoryAt,
  file: existsAt,
  glob: matchesGlob,
  script: findsScript,
};

/**
 * Tells whether a referenced path is produced by the workflow itself, as the same path, a parent or
 * a child.
 */
const overlaps =
  (path: string) =>
  (produced: string): boolean =>
    produced === path ||
    Str.startsWith(`${path}${SEPARATOR}`)(produced) ||
    Str.startsWith(`${produced}${SEPARATOR}`)(path);

/**
 * Tells whether a reference is neither produced by the workflow, present in the repository nor
 * ignored by git.
 */
const isMissing = Effect.fn("isMissing")(function* isMissing(
  root: string,
  produced: readonly string[],
  found: WorkflowReference,
) {
  const prefix = staticPrefix(found.path);
  if (pipe(produced, Arr.some(overlaps(prefix)))) {
    return false;
  }
  if (yield* RESOLVERS[found.kind](root, found.path)) {
    return false;
  }
  return !(yield* isIgnored(root, found.path));
});

/**
 * Rule that reports paths a workflow names but the repository lacks, so stale references fail
 * before CI runs.
 * @hime5 msch.workflow-path.rule
 */
export const workflowPath = defineRule({
  meta: {
    description: "Reports a path that a workflow names and the repository does not have",
    kinds: ["workflow"],
  },
  check: ({ project, source, report }) =>
    Effect.gen(function* checkPaths() {
      for (const yaml of Option.toArray(Option.fromNullishOr(source.yaml))) {
        const produced = producedPaths(yaml);
        const missing = yield* Effect.filter(workflowReferences(yaml), (found) =>
          isMissing(project.root, produced, found),
        );
        for (const found of missing) {
          report({
            line: found.line,
            column: found.column,
            message: `${found.field} names ${found.path}, which is not ${EXPECTED[found.kind]} in this repository. Point it at a path that exists or remove it.`,
          });
        }
      }
    }).pipe(inRepository),
});
