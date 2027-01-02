import { PACKAGE_JSON_FILE } from "@r_masseater/glossary";
import { publicEntriesOf, publishedWorkspaces } from "@r_masseater/msch-workspace/package";
import { namesIn } from "@r_masseater/pnpm-files";
import { decodePackageJson } from "@r_masseater/pnpm-files/npm";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import {
  Array as Arr,
  Effect,
  HashMap,
  HashSet,
  Number as Num,
  Option,
  Order,
  Record as Rec,
  pipe,
} from "effect";

import { entryProblems } from "./entry-sizes.ts";
import type { Measured } from "./entry-sizes.ts";
import { importersOf } from "./importers.ts";
import { installedClosure, installedSize } from "./installed-closure.ts";
import { budgetProblemAt, megabytes, stackProblems } from "./stack-dependencies.ts";

type PublicEntry = ReturnType<typeof publicEntriesOf>[number];
type PublishedWorkspace = Effect.Success<ReturnType<typeof publishedWorkspaces>>[number];
type Problem = ReturnType<typeof stackProblems>[number];
type Importers = Effect.Success<ReturnType<typeof importersOf>>;

/** @hime5 msch.install-size.listed-largest */
const LISTED_LARGEST = 5;

/** @hime5 msch.install-size.size-concurrency */
const SIZE_CONCURRENCY = 32;

/** @hime5 msch.install-size.start */
const START = 0;

/** @hime5 msch.install-size.single-entry */
const SINGLE_ENTRY = 1;

/** @hime5 msch.install-size.dependency-size */
interface DependencySize {
  readonly name: string;
  readonly size: number;
  readonly entries: readonly string[];
}

/** @hime5 msch.install-size.published */
interface Published {
  readonly workspace: PublishedWorkspace;
  readonly entries: readonly PublicEntry[];
  readonly provided: HashSet.HashSet<string>;
}

/** @hime5 msch.install-size.overrun */
interface Overrun {
  readonly workspace: PublishedWorkspace;
  readonly total: number;
  readonly largest: readonly DependencySize[];
  readonly entryCount: number;
}

const usageHint = (dependency: DependencySize, entryCount: number): string => {
  const partial =
    entryCount > SINGLE_ENTRY &&
    dependency.entries.length > START &&
    dependency.entries.length < entryCount;
  if (!partial) {
    return "";
  }
  return ` (imported only from ${Arr.join(dependency.entries, ", ")})`;
};

const listed = ({ largest, entryCount }: Overrun): string =>
  pipe(
    largest,
    Arr.map(
      (dependency) =>
        `${dependency.name} ${megabytes(dependency.size)}${usageHint(dependency, entryCount)}`,
    ),
    Arr.join(", "),
  );

const budgetProblem = (overrun: Overrun): ReturnType<typeof budgetProblemAt> =>
  budgetProblemAt({
    configFile: overrun.workspace.configFile,
    message: `installing this package adds ${megabytes(overrun.total)} of dependencies besides its peers, over the ${overrun.workspace.installLimits.total.text} in the installSize of the published-library preset. Largest: ${listed(overrun)}. Make a dependency imported only from some library entries an optional peer, make one that a bin needs at startup a required peer, move one that the installing project already has to peerDependencies, or replace a heavy one. Raise installSize only when none of these applies.`,
  });

const measure = Effect.fn(function* measure(
  { workspace, provided }: Published,
  direct: readonly string[],
) {
  const closures = yield* Effect.forEach(
    direct,
    (name) =>
      installedClosure({ provided, from: workspace.directory, name }).pipe(
        Effect.map((packages) => [name, packages] as const),
      ),
    { concurrency: 1 },
  );
  const everything = pipe(
    closures,
    Arr.flatMap(([, packages]) => Arr.fromIterable(packages)),
    HashSet.fromIterable,
  );
  const measured = yield* Effect.forEach(
    everything,
    (found) => installedSize(found).pipe(Effect.map((size) => [found, size] as const)),
    { concurrency: SIZE_CONCURRENCY },
  );
  const sizes = HashMap.fromIterable(measured);
  const sizeOf = (packages: HashSet.HashSet<string>): number =>
    packages.pipe(
      Arr.fromIterable,
      Arr.map((found) =>
        sizes.pipe(
          HashMap.get(found),
          Option.getOrElse(() => START),
        ),
      ),
      Num.sumAll,
    );
  return { closures, sizeOf, total: sizeOf(everything) } satisfies Measured;
});

const bySizeDescending = Order.mapInput(
  Order.flip(Order.Number),
  (dependency: DependencySize) => dependency.size,
);

const entryCountOf = (entries: readonly PublicEntry[]): number =>
  pipe(
    entries,
    Arr.map((entry) => entry.label),
    Arr.dedupe,
  ).length;

const totalProblems = Effect.fn(function* totalProblems(
  { workspace, entries }: Published,
  { closures, sizeOf, total }: Measured,
  importers: Importers,
) {
  if (total <= workspace.installLimits.total.bytes) {
    return [];
  }
  const largest = pipe(
    closures,
    Arr.map(([name, packages]): DependencySize => ({
      name,
      size: sizeOf(packages),
      entries: importers(name),
    })),
    Arr.sortBy(bySizeDescending),
    Arr.take(LISTED_LARGEST),
  );
  const problem = yield* budgetProblem({
    workspace,
    total,
    largest,
    entryCount: entryCountOf(entries),
  });
  return [problem];
});

const sizeProblems = Effect.fn(function* sizeProblems(
  published: Published,
  direct: readonly string[],
) {
  const { workspace, entries } = published;
  const measured = yield* measure(published, direct);
  const importers = yield* importersOf({ directory: workspace.directory, entries });
  const total = yield* totalProblems(published, measured, importers);
  const byEntry = yield* entryProblems({ workspace, entries, measured, importers });
  return [...total, ...byEntry];
});

const problemsOf = Effect.fn(function* problemsOf(
  workspace: PublishedWorkspace,
  file: string,
  source: string,
) {
  const files = yield* RepositoryFiles;
  const manifest = decodePackageJson(source);
  if (Option.isNone(manifest)) {
    return [];
  }
  const dependencies = Option.getOrElse(
    Option.fromUndefinedOr(manifest.value.dependencies),
    () => ({}),
  );
  const entries = publicEntriesOf({
    manifest: manifest.value,
    join: (target) => files.join(workspace.directory, target),
    packEntries: workspace.packEntries,
  });
  const provided = HashSet.fromIterable(namesIn(manifest.value, ["peerDependencies"]));
  const sized = yield* sizeProblems({ workspace, entries, provided }, Rec.keys(dependencies));
  return [...stackProblems(file, source, dependencies), ...sized];
});

const workspaceProblems = Effect.fn(function* workspaceProblems(workspace: PublishedWorkspace) {
  const files = yield* RepositoryFiles;
  const file = files.join(workspace.directory, PACKAGE_JSON_FILE);
  const source = yield* files.readFile(file);
  return yield* Option.match(source, {
    onNone: () => Effect.succeed<readonly Problem[]>([]),
    onSome: (text) => problemsOf(workspace, file, text),
  });
});

/** @internal */
export const checkPublishedPackages = Effect.fn(function* checkPublishedPackages(root: string) {
  const workspaces = yield* publishedWorkspaces(root);
  const found = yield* Effect.forEach(workspaces, workspaceProblems, { concurrency: 1 });
  return Arr.flatten(found);
});
