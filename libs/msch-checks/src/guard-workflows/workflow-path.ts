import { defineRule, inputKind } from "@r_masseater/fu4";
import { ACTION_FILES } from "@r_masseater/msch-vocabulary";
import {
  existsAt,
  isDirectoryAt,
  isIgnored,
  staticPrefix,
} from "@r_masseater/msch-workspace/path-existence";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

import { inRepository } from "./repository-services.ts";
import { producedPaths, workflowReferences } from "./workflow-references.ts";
import type { ReferenceKind, WorkflowReference } from "./workflow-references.ts";

/** @hime5 msch.workflow-path.separator */
const SEPARATOR = "/";

/** @hime5 msch.workflow-path.expected */
const EXPECTED: Readonly<Record<ReferenceKind, string>> = {
  action: "a directory with action.yml",
  directory: "a directory",
  file: "a file",
  glob: "a pattern that matches a tracked file",
  script: "a file",
};

/** @hime5 msch.workflow-path.resolver */
type Resolver = (root: string, path: string) => Effect.Effect<boolean, never, RepositoryFiles>;

const matchesAny = Effect.fn(function* matchesAny(root: string, pathspecs: readonly string[]) {
  const files = yield* RepositoryFiles;
  const matched = yield* files.matchingFiles(root, pathspecs);
  const present = yield* Effect.findFirst(matched, (name) => existsAt(root, name));
  return Option.isSome(present);
});

const matchesGlob: Resolver = (root, path) => matchesAny(root, [`:(glob)${path}`]);

const hasAction: Resolver = Effect.fn(function* hasAction(root: string, path: string) {
  const found = yield* Effect.forEach(
    ACTION_FILES,
    (name) => existsAt(root, `${path}${SEPARATOR}${name}`),
    { concurrency: 1 },
  );
  return pipe(found, Arr.some(Boolean));
});

const suffixAt =
  (segments: readonly string[]) =>
  (index: number): string =>
    `:(glob)**/${pipe(segments, Arr.drop(index), Arr.join(SEPARATOR))}`;

const findsScript: Resolver = Effect.fn(function* findsScript(root: string, path: string) {
  if (yield* existsAt(root, path)) {
    return true;
  }
  const segments = Str.split(path, SEPARATOR);
  return yield* matchesAny(root, Arr.makeBy(segments.length, suffixAt(segments)));
});

/** @hime5 msch.workflow-path.resolvers */
const RESOLVERS: Readonly<Record<ReferenceKind, Resolver>> = {
  action: hasAction,
  directory: isDirectoryAt,
  file: existsAt,
  glob: matchesGlob,
  script: findsScript,
};

const overlaps =
  (path: string) =>
  (produced: string): boolean =>
    produced === path ||
    Str.startsWith(`${path}${SEPARATOR}`)(produced) ||
    Str.startsWith(`${produced}${SEPARATOR}`)(path);

const isMissing = Effect.fn(function* isMissing(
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

/** @hime5 msch.workflow-path.rule */
export const workflowPath = defineRule({
  meta: {
    description: "Reports a path that a workflow names and the repository does not have",
    kinds: [inputKind().workflow, inputKind().action],
    readsOtherFiles: true,
  },
  check: Effect.fn(
    function* check({ project, source, report }) {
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
    },
    (effect) => inRepository(effect),
  ),
});
