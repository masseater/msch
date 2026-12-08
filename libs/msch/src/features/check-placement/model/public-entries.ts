import { PACKAGE_JSON_FILE } from "@r_masseater/node-repo/kestrion";
import { decodePackageJson } from "@r_masseater/node-repo/kestrion/npm";
import type { RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { isPublicEntry, moduleTree, verticalSliceArchitecture } from "@r_masseater/wism/presets";
import type { Kind } from "@r_masseater/wism/presets";
import { Array as Arr, Effect, Option, pipe } from "effect";

import { publicEntriesOf } from "#/shared/package/index.ts";
import type { PublicEntry } from "#/shared/package/index.ts";
import { workspaceKind } from "#/shared/workspace/index.ts";
import type { WorkspaceKind } from "#/shared/workspace/index.ts";

import { fileProblem as problemAt, memberWorkspaces } from "./member-sources.ts";

/**
 * Rule id for a package export or bin that points inside a slice or module.
 * @hime5 msch.check-public-entries.rule
 */
const ENTRY_RULE: RuleName = "public-entry";

/**
 * Module architecture used to judge entry points for each workspace kind.
 * @hime5 msch.check-public-entries.kinds
 */
const KINDS: Readonly<Record<WorkspaceKind, Kind>> = {
  "vertical-slice-architecture": verticalSliceArchitecture(),
  "module-tree": moduleTree(),
};

/**
 * Explanation and allowed entry locations for each workspace kind.
 * @hime5 msch.check-public-entries.message
 */
const ENTRY_MESSAGE: Readonly<Record<WorkspaceKind, string>> = {
  "vertical-slice-architecture":
    "is a package entry that points inside a slice. Point exports and bin at bin/<name>.ts, src/app/<entry>.ts or a slice's index.ts.",
  "module-tree":
    "is a package entry that points inside a module. Point exports and bin at bin/<name>.ts, a file directly in src/ or a module's src/<module>/index.ts.",
};

/**
 * Reports the package entries of one workspace that point at files its architecture does not allow
 * as entries.
 */
const entryProblems = Effect.fn("entryProblems")(function* entryProblems(
  root: string,
  workspace: string,
) {
  const files = yield* RepositoryFiles;
  const directory = files.join(root, workspace);
  const text = yield* files.readFile(files.join(directory, PACKAGE_JSON_FILE));
  const join = (target: string): string => files.join(directory, target);
  const kind = yield* workspaceKind(root, workspace).pipe(Effect.orDie);
  const isEntry = isPublicEntry(KINDS[kind]);
  return pipe(
    text,
    Option.flatMap(decodePackageJson),
    Option.map((manifest) => publicEntriesOf({ manifest, join, packEntries: [] })),
    Option.getOrElse((): readonly PublicEntry[] => []),
    Arr.filter(({ source }) => !isEntry(files.relative(directory, source))),
    Arr.map(({ label, source }) =>
      problemAt({ file: source, rule: ENTRY_RULE, message: `${label} ${ENTRY_MESSAGE[kind]}` }),
    ),
  );
});

/**
 * Reports misplaced package entries across all member workspaces.
 * @internal
 */
export const checkPublicEntries = Effect.fn("checkPublicEntries")(function* checkPublicEntries(
  root: string,
) {
  const workspaces = yield* memberWorkspaces(root);
  const entries = yield* Effect.forEach(workspaces, (workspace) => entryProblems(root, workspace), {
    concurrency: 1,
  });
  return Arr.flatten(entries);
});
