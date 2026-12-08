import { PACKAGE_JSON_FILE } from "@r_masseater/node-repo/kestrion";
import { decodePackageJson } from "@r_masseater/node-repo/kestrion/npm";
import { problemInFile } from "@r_masseater/repo-kit/problem";
import type { RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Predicate, Record as Rec, pipe } from "effect";

import { memberWorkspaces } from "./member-sources.ts";
import { shadcnAliasProblems } from "./shadcn-ui-alias.ts";

/** @hime5 msch.source-aliases.alias-rule Name under which package import aliases into src/ other than the one allowed are reported. */
const ALIAS_RULE: RuleName = "source-alias";

/** @hime5 msch.source-aliases.source-alias The one subpath import key a workspace may use to reach its own sources. */
const SOURCE_ALIAS = "#/*";

/** @hime5 msch.source-aliases.source-target Target the allowed source alias must map to. */
const SOURCE_TARGET = "./src/*";

/** @hime5 msch.source-aliases.source-prefix Pattern of an import target that points into the src/ folder. */
const SOURCE_PREFIX = /^\.\/src(?:\/|$)/u;

/** @hime5 msch.source-aliases.alias-message Advice given for a folder alias into src/, so imports name the layer and slice they use. */
const ALIAS_MESSAGE = `points into src/ under its own name. Import source through "${SOURCE_ALIAS}": "${SOURCE_TARGET}" only, so an import names the layer and slice it uses instead of a folder alias.`;

const targetsOf = (target: unknown): readonly string[] => {
  if (Predicate.isString(target)) {
    return [target];
  }
  if (Predicate.isObject(target)) {
    return pipe(Rec.values(target), Arr.flatMap(targetsOf));
  }
  return [];
};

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

/** @internal */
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
