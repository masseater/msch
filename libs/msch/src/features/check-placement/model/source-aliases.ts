import { PACKAGE_JSON_FILE } from "@r_masseater/node-repo/kestrion";
import { decodePackageJson } from "@r_masseater/node-repo/kestrion/npm";
import { problemInFile } from "@r_masseater/repo-kit/problem";
import type { RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Predicate, Record as Rec, pipe } from "effect";

import { memberWorkspaces } from "./member-sources.ts";
import { shadcnAliasProblems } from "./shadcn-ui-alias.ts";

/**
 * Name under which package import aliases into src/ other than the one allowed are reported.
 * @hime5 msch.source-aliases.alias-rule
 */
const ALIAS_RULE: RuleName = "source-alias";

/**
 * The one subpath import key a workspace may use to reach its own sources.
 * @hime5 msch.source-aliases.source-alias
 */
const SOURCE_ALIAS = "#/*";

/**
 * Target the allowed source alias must map to.
 * @hime5 msch.source-aliases.source-target
 */
const SOURCE_TARGET = "./src/*";

/**
 * Pattern of an import target that points into the src/ folder.
 * @hime5 msch.source-aliases.source-prefix
 */
const SOURCE_PREFIX = /^\.\/src(?:\/|$)/u;

/**
 * Advice given for a folder alias into src/, so imports name the layer and slice they use.
 * @hime5 msch.source-aliases.alias-message
 */
const ALIAS_MESSAGE = `points into src/ under its own name. Import source through "${SOURCE_ALIAS}": "${SOURCE_TARGET}" only, so an import names the layer and slice it uses instead of a folder alias.`;

/** Flattens a package imports target, possibly nested under conditions, into its paths. */
const targetsOf = (target: unknown): readonly string[] => {
  if (Predicate.isString(target)) {
    return [target];
  }
  if (Predicate.isObject(target)) {
    return pipe(Rec.values(target), Arr.flatMap(targetsOf));
  }
  return [];
};

/** Tells whether an imports entry reaches into src/ without being the single allowed alias. */
const intoSource = ([key, target]: readonly [string, unknown]): boolean =>
  !(
    key === SOURCE_ALIAS &&
    pipe(
      targetsOf(target),
      Arr.every((path) => path === SOURCE_TARGET),
    )
  ) &&
  pipe(
    targetsOf(target),
    Arr.some((path) => SOURCE_PREFIX.test(path)),
  );

/** Reads a workspace manifest and reports each imports entry that aliases a folder of src/. */
const aliasProblems = Effect.fn("aliasProblems")(function* aliasProblems(
  root: string,
  workspace: string,
) {
  const files = yield* RepositoryFiles;
  const manifest = files.join(root, workspace, PACKAGE_JSON_FILE);
  const text = yield* files.readFile(manifest);
  return pipe(
    text,
    Option.flatMap(decodePackageJson),
    Option.flatMap(({ imports }) => Option.liftPredicate(imports, Predicate.isObject)),
    Option.map((imports): readonly (readonly [string, unknown])[] => Rec.toEntries(imports)),
    Option.getOrElse((): readonly (readonly [string, unknown])[] => Arr.empty()),
    Arr.filter(intoSource),
    Arr.map(([key]) => problemInFile(ALIAS_RULE)(manifest, `"${key}" ${ALIAS_MESSAGE}`)),
  );
});

/**
 * Checks every member workspace for package and shadcn aliases that point into src/ in ways other
 * than the allowed one.
 * @internal
 */
export const checkSourceAliases = Effect.fn("checkSourceAliases")(function* checkSourceAliases(
  root: string,
) {
  const workspaces = yield* memberWorkspaces(root);
  const found = yield* Effect.forEach(
    workspaces,
    (workspace) =>
      Effect.all([aliasProblems(root, workspace), shadcnAliasProblems(root, workspace)], {
        concurrency: 1,
      }),
    { concurrency: 1 },
  );
  return pipe(found, Arr.flatten, Arr.flatten);
});
