import { PACKAGE_JSON_FILE } from "@r_masseater/node-repo/kestrion";
import { decodePackageJson } from "@r_masseater/node-repo/kestrion/npm";
import type { RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { isPublicEntry, moduleTree } from "@r_masseater/wism/presets";
import { Array as Arr, Effect, Option, pipe } from "effect";

import { publicEntriesOf } from "#/package/index.ts";
import type { PublicEntry } from "#/package/index.ts";

import { fileProblem as problemAt, memberWorkspaces } from "./member-sources.ts";

/** @hime5 msch.check-public-entries.rule */
const ENTRY_RULE: RuleName = "public-entry";

/** @hime5 msch.check-public-entries.message */
const ENTRY_MESSAGE =
  "is a package entry that points inside a module. Point exports and bin at bin/<name>.ts, a file directly in src/ or a module's src/<module>/index.ts.";

/** @hime5 msch.check-public-entries.is-entry */
const isEntry = isPublicEntry(moduleTree());

const entryProblems = Effect.fn("entryProblems")(function* entryProblems(
  root: string,
  workspace: string,
) {
  const files = yield* RepositoryFiles;
  const directory = files.join(root, workspace);
  const text = yield* files.readFile(files.join(directory, PACKAGE_JSON_FILE));
  const join = (target: string): string => files.join(directory, target);
  return pipe(
    text,
    Option.flatMap(decodePackageJson),
    Option.map((manifest) => publicEntriesOf({ manifest, join, packEntries: [] })),
    Option.getOrElse((): readonly PublicEntry[] => []),
    Arr.filter(({ source }) => !isEntry(files.relative(directory, source))),
    Arr.map(({ label, source }) =>
      problemAt({ file: source, rule: ENTRY_RULE, message: `${label} ${ENTRY_MESSAGE}` }),
    ),
  );
});

/** @internal */
export const checkPublicEntries = Effect.fn("checkPublicEntries")(function* checkPublicEntries(
  root: string,
) {
  const workspaces = yield* memberWorkspaces(root);
  const entries = yield* Effect.forEach(workspaces, (workspace) => entryProblems(root, workspace), {
    concurrency: 1,
  });
  return Arr.flatten(entries);
});
