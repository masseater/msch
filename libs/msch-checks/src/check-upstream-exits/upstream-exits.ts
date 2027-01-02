import { PNPM_WORKSPACE_FILE } from "@r_masseater/glossary";
import { CARGO_LOCK_FILE, CARGO_TOML_FILE, WORKSPACE_SECTION } from "@r_masseater/msch-vocabulary";
import { lockedPackages } from "@r_masseater/msch-workspace/locked-packages";
import type { registryRelease } from "@r_masseater/msch-workspace/registry-releases";
import { problemAtIndex } from "@r_masseater/msch-workspace/text-position";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, HashMap, HashSet, Option, Record as Rec, pipe } from "effect";

import {
  cargoDeviations,
  commentsByLine,
  lockedCratePairs,
  workspaceDeviations,
} from "./deviation-entries.ts";
import type { DeviationEntry, Deviations } from "./deviation-entries.ts";
import {
  GRAMMAR,
  describeCondition,
  exitTextOf,
  isUnused,
  parseCondition,
} from "./exit-condition.ts";
import type { ExitCondition, Published } from "./exit-condition.ts";
import { exitEntries, metExits, satisfiesPublishedRange } from "./met-exits.ts";
import type { ExitEntry, MetExit } from "./met-exits.ts";

type Registry = Parameters<typeof registryRelease>[0];

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.upstream-exits.rule */
const RULE: RuleName = "upstream-exit";

/** @hime5 msch.upstream-exits.cargo-lock */
const CARGO_LOCK = CARGO_LOCK_FILE;

/** @hime5 msch.upstream-exits.root-files */
const ROOT_FILES = [
  { name: PNPM_WORKSPACE_FILE, deviationsOf: workspaceDeviations },
  { name: CARGO_TOML_FILE, deviationsOf: cargoDeviations },
] as const;

/** @hime5 msch.upstream-exits.reason */
const REASON =
  "Every deviation from an upstream package is temporary, and the comment says when to go back to the official package so that msch audit can tell.";

/** @hime5 msch.upstream-exits.stray */
const STRAY =
  "An exit condition belongs at the end of the line of an overrides, patchedDependencies, packageExtensions or [patch] entry. Move it there or delete it.";

/** @hime5 msch.upstream-exits.read-file */
interface ReadFile {
  readonly file: string;
  readonly source: string;
  readonly deviations: Deviations;
}

/** @hime5 msch.upstream-exits.locked-versions */
type LockedVersions = Readonly<Record<Registry, HashMap.HashMap<string, readonly string[]>>>;

/** @hime5 msch.upstream-exits.met-locked-exit */
interface MetLockedExit {
  readonly condition: Published;
  readonly version: string;
}

const versionsByName = (
  pairs: readonly (readonly [string, string])[],
): HashMap.HashMap<string, readonly string[]> =>
  HashMap.fromIterable(
    pipe(
      Arr.groupBy(pairs, ([name]) => name),
      Rec.toEntries,
      Arr.map(
        ([name, entries]) =>
          [
            name,
            pipe(
              entries,
              Arr.map(([, version]) => version),
              Arr.dedupe,
            ),
          ] as const,
      ),
    ),
  );

const crateLockedVersions = Effect.fn(function* crateLockedVersions(root: string) {
  const files = yield* RepositoryFiles;
  const source = yield* files.readFile(files.join(root, CARGO_LOCK));
  return pipe(
    source,
    Option.map((text) => versionsByName(lockedCratePairs(text))),
    Option.getOrElse(() => HashMap.empty<string, readonly string[]>()),
  );
});

const lockedVersionsIn = Effect.fn(function* lockedVersionsIn(root: string) {
  const [npm, crate] = yield* Effect.all(
    [Effect.map(lockedPackages(root), versionsByName), crateLockedVersions(root)],
    {
      concurrency: "unbounded",
    },
  );
  return { npm, crate } satisfies LockedVersions;
});

const metByLockfile =
  (locked: LockedVersions) =>
  (condition: ExitCondition): Option.Option<MetLockedExit> => {
    if (condition.kind !== "published") {
      return Option.none();
    }
    return pipe(
      HashMap.get(locked[condition.registry], condition.name),
      Option.flatMap(Arr.findFirst((version) => satisfiesPublishedRange(version, condition.range))),
      Option.map((version): MetLockedExit => ({ condition, version })),
    );
  };

const messageFor = (
  entry: DeviationEntry,
  exitText: Option.Option<string>,
  locked: LockedVersions,
): Option.Option<string> => {
  if (Option.isNone(exitText)) {
    return Option.some(
      `${entry.section} entry ${entry.key} has no exit condition. ${REASON} Add \`# exit: <condition>\` at the end of the line, where the condition is ${GRAMMAR}.`,
    );
  }
  const conditions = parseCondition(exitText.value);
  if (Option.isNone(conditions)) {
    return Option.some(
      `The exit condition \`${exitText.value}\` of ${entry.key} is not one msch audit can check. Write ${GRAMMAR}.`,
    );
  }
  if (entry.section !== WORKSPACE_SECTION.overrides && pipe(conditions.value, Arr.some(isUnused))) {
    return Option.some(
      `\`unused\` is checked only for overrides, by the unused-override and removable-override checks. Give ${entry.key} a condition on a release or an issue.`,
    );
  }
  return pipe(
    conditions.value,
    Arr.map(metByLockfile(locked)),
    Arr.getSomes,
    Arr.head,
    Option.map(
      ({ condition, version }) =>
        `${entry.section} entry ${entry.key} has exit condition \`${describeCondition(condition)}\`, which the locked ${condition.name}@${version} already satisfies. Remove the deviation and run verify, or update the exit condition if the deviation is still needed.`,
    ),
  );
};

const entryProblems = (read: ReadFile, locked: LockedVersions): readonly Problem[] => {
  const comments = commentsByLine(read.deviations.comments);
  return pipe(
    read.deviations.entries,
    Arr.flatMap((entry) => {
      const exitText = pipe(
        HashMap.get(comments, entry.line),
        Option.flatMap(({ text }) => exitTextOf(text)),
      );
      return pipe(
        messageFor(entry, exitText, locked),
        Option.map((message) => problemAtIndex(RULE)(read.file, read.source)(entry.index, message)),
        Option.toArray,
      );
    }),
  );
};

const strayProblems = (read: ReadFile): readonly Problem[] => {
  const entryLines = HashSet.fromIterable(
    pipe(
      read.deviations.entries,
      Arr.map(({ line }) => line),
    ),
  );
  return pipe(
    read.deviations.comments,
    Arr.filter(
      (comment) =>
        Option.isSome(exitTextOf(comment.text)) && !HashSet.has(entryLines, comment.line),
    ),
    Arr.map((comment) => problemAtIndex(RULE)(read.file, read.source)(comment.index, STRAY)),
  );
};

const readRootFiles = Effect.fn(function* readRootFiles(root: string) {
  const files = yield* RepositoryFiles;
  const read = yield* Effect.forEach(
    ROOT_FILES,
    ({ name, deviationsOf }) => {
      const file = files.join(root, name);
      return Effect.map(
        files.readFile(file),
        Option.map((source): ReadFile => ({ file, source, deviations: deviationsOf(source) })),
      );
    },
    { concurrency: "unbounded" },
  );
  return Arr.getSomes(read);
});

/** @internal */
export const checkUpstreamExits = Effect.fn(function* checkUpstreamExits(root: string) {
  const [read, locked] = yield* Effect.all([readRootFiles(root), lockedVersionsIn(root)], {
    concurrency: "unbounded",
  });
  return pipe(
    read,
    Arr.flatMap((file) => [...entryProblems(file, locked), ...strayProblems(file)]),
  );
});

/**
 * @hime5 msch.upstream-exits.file-exit
 * @internal
 */
export interface FileExit {
  readonly file: string;
  readonly met: MetExit;
}

/** @internal */
export const upstreamExitsMet = Effect.fn(function* upstreamExitsMet(root: string) {
  const read = yield* readRootFiles(root);
  const perFile = yield* Effect.forEach(
    read,
    ({ file, deviations }) => {
      const entries: readonly ExitEntry[] = exitEntries(deviations);
      return Effect.map(
        metExits(entries),
        Arr.map((met): FileExit => ({ file, met })),
      );
    },
    { concurrency: 1 },
  );
  return Arr.flatten(perFile);
});
