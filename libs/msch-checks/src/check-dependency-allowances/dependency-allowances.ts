import { requiredStack } from "@r_masseater/msch-vocabulary";
import { problemAtIndex } from "@r_masseater/msch-workspace/text-position";
import { workspaceDirectories } from "@r_masseater/msch-workspace/workspace";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Effect, Predicate, pipe } from "effect";
import { minimatch } from "minimatch";

import {
  bannedDependencies,
  listDependencies,
  ownPeers,
  withOwnPeers,
  withRemotionVideos,
  workspaceOf,
} from "#/check-dependencies/index.ts";

import { importsOf } from "./peer-imports.ts";
import type { WrittenImport } from "./peer-imports.ts";
import { writtenAllowances } from "./written-allowances.ts";
import type { WrittenAllowance } from "./written-allowances.ts";

type Dependency = Parameters<typeof workspaceOf>[0];

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.dependency-allowance-checks.unused-rule */
const UNUSED_RULE: RuleName = "unused-dependency-allowance";

/** @hime5 msch.dependency-allowance-checks.import-rule */
const IMPORT_RULE: RuleName = "own-peer-import";

/** @hime5 msch.dependency-allowance-checks.root-directory */
const ROOT_DIRECTORY = ".";

/** @hime5 msch.dependency-allowance-checks.read-concurrency */
const READ_CONCURRENCY = 16;

/** @hime5 msch.dependency-allowance-checks.imported-peer */
interface ImportedPeer {
  readonly dependency: Dependency;
  readonly imports: readonly WrittenImport[];
}

const allows =
  (dependency: Dependency) =>
  ({ directory, globs, fields }: WrittenAllowance): boolean =>
    workspaceOf(dependency) === directory &&
    Arr.contains(fields, dependency.field) &&
    pipe(
      globs,
      Arr.some((glob) => minimatch(dependency.name, glob)),
    );

/** @hime5 msch.dependency-allowance-checks.judged */
interface Judged {
  readonly needed: readonly Dependency[];
  readonly imported: readonly ImportedPeer[];
}

const judged = Effect.fn(function* judged(root: string, directories: readonly string[]) {
  const dependencies = yield* listDependencies(root);
  const peers = yield* ownPeers(root);
  const rules = withRemotionVideos({ banned: requiredStack }, dependencies);
  const beyondPeers = bannedDependencies(withOwnPeers(rules, dependencies, peers), dependencies);
  const allowedAsPeers = pipe(
    bannedDependencies(rules, dependencies),
    Arr.filter((dependency) => !beyondPeers.includes(dependency)),
  );
  const found = yield* Effect.forEach(
    allowedAsPeers,
    (dependency) =>
      importsOf({ root, directories, directory: workspaceOf(dependency) }, dependency.name).pipe(
        Effect.map((imports): ImportedPeer => ({ dependency, imports })),
      ),
    { concurrency: 1 },
  );
  const imported = pipe(
    found,
    Arr.filter(({ imports }) => Arr.isReadonlyArrayNonEmpty(imports)),
  );
  const result: Judged = {
    needed: [
      ...beyondPeers,
      ...pipe(
        imported,
        Arr.map(({ dependency }) => dependency),
      ),
    ],
    imported,
  };
  return result;
});

const unusedProblem = ({
  file,
  source,
  start,
  name,
  reason,
  directory,
}: WrittenAllowance): Problem =>
  problemAtIndex(UNUSED_RULE)(file, source)(
    start,
    `The allowance "${reason}" names ${name}, but ${directory} declares no dependency that needs it there: the package is gone from that field of package.json, the stack does not ban it, or one of our own packages asks for it as a peer and no file here imports it. Remove ${name} from the allowance.`,
  );

const importProblems = ({ dependency, imports }: ImportedPeer): readonly Problem[] =>
  pipe(
    imports,
    Arr.map(({ file, source, start }) =>
      problemAtIndex(IMPORT_RULE)(file, source)(
        start,
        `${dependency.name} is banned by the stack, and ${dependency.manifest} may list it only because one of our own packages asks for it as a peer. Importing it here builds on it directly. Use what that package exports, or allow it with a reason in msch.${dependency.field} of the vite.config.ts of this workspace.`,
      ),
    ),
  );

/** @internal */
export const checkDependencyAllowances = Effect.fn(function* checkDependencyAllowances(
  root: string,
) {
  const directories = yield* workspaceDirectories(root);
  const { needed, imported } = yield* judged(root, directories);
  const written = yield* Effect.forEach(
    [ROOT_DIRECTORY, ...directories],
    (directory) => writtenAllowances(root, directory),
    { concurrency: READ_CONCURRENCY },
  );
  const allowances = Arr.flatten(written);
  const isUsed = (allowance: WrittenAllowance): boolean =>
    pipe(
      needed,
      Arr.some((dependency) => allows(dependency)(allowance)),
    );
  return [
    ...pipe(allowances, Arr.filter(Predicate.not(isUsed)), Arr.map(unusedProblem)),
    ...pipe(
      imported,
      Arr.filter(({ dependency }) => !pipe(allowances, Arr.some(allows(dependency)))),
      Arr.flatMap(importProblems),
    ),
  ];
});
