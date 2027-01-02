import { isBinEntry } from "@r_masseater/msch-workspace/package";
import type { publicEntriesOf, publishedWorkspaces } from "@r_masseater/msch-workspace/package";
import { Array as Arr, Effect, HashSet, Option, Record as Rec, pipe } from "effect";

import type { importersOf } from "./importers.ts";
import { budgetProblemAt, megabytes } from "./stack-dependencies.ts";

type PublishedWorkspace = Effect.Success<ReturnType<typeof publishedWorkspaces>>[number];
type InstallLimits = PublishedWorkspace["installLimits"];

/** @hime5 msch.entry-sizes.rule */
const RULE = "entry-install-size";

/** @hime5 msch.install-size.measured */
export interface Measured {
  readonly closures: readonly (readonly [string, HashSet.HashSet<string>])[];
  readonly sizeOf: (packages: HashSet.HashSet<string>) => number;
  readonly total: number;
}

/** @hime5 msch.entry-sizes.given */
interface Given {
  readonly workspace: PublishedWorkspace;
  readonly entries: ReturnType<typeof publicEntriesOf>;
  readonly measured: Measured;
  readonly importers: Effect.Success<ReturnType<typeof importersOf>>;
}

const overLimit =
  ({ measured: { closures, sizeOf }, importers }: Given, { entries, perEntry }: InstallLimits) =>
  (subpath: string): Option.Option<string> => {
    const reached = pipe(
      closures,
      Arr.filter(([name]) => Arr.contains(importers(name), subpath)),
    );
    const size = pipe(
      reached,
      Arr.flatMap(([, packages]) => Arr.fromIterable(packages)),
      HashSet.fromIterable,
      sizeOf,
    );
    const names = pipe(
      reached,
      Arr.map(([name]) => name),
      Arr.join(", "),
    );
    return pipe(
      Rec.get(entries, subpath),
      Option.orElse(() => perEntry),
      Option.filter(({ bytes }) => size > bytes),
      Option.map(
        ({ text }) =>
          `${subpath} brings in ${megabytes(size)} of dependencies besides the peers, over its limit of ${text} in the published-library preset: ${names}. Make a heavy one an optional peer and load it with import() where it is used, or move the code that needs it to another subpath.`,
      ),
    );
  };

const unknownSubpath = (subpath: string): string =>
  `The published-library preset gives a limit to ${subpath}, which package.json does not export. Name a subpath of exports, or delete the limit.`;

export const entryProblems = Effect.fn(function* entryProblems(given: Given) {
  const { installLimits, configFile } = given.workspace;
  const subpaths = pipe(
    given.entries,
    Arr.filter((entry) => !isBinEntry(entry)),
    Arr.map(({ label }) => label),
    Arr.dedupe,
  );
  const unknown = pipe(Rec.keys(installLimits.entries), Arr.difference(subpaths));
  const messages = [
    ...pipe(subpaths, Arr.map(overLimit(given, installLimits)), Arr.getSomes),
    ...pipe(unknown, Arr.map(unknownSubpath)),
  ];
  return yield* Effect.forEach(
    messages,
    (message) => budgetProblemAt({ configFile, rule: RULE, message }),
    { concurrency: 1 },
  );
});
