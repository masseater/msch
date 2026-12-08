import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, HashMap, HashSet, Option, pipe } from "effect";

import { problemAtIndex } from "#/shared/lib/text-position.ts";

import { cargoDeviations, commentsByLine, workspaceDeviations } from "./deviation-entries.ts";
import type { DeviationEntry, Deviations } from "./deviation-entries.ts";
import { GRAMMAR, exitTextOf, isUnused, parseCondition } from "./exit-condition.ts";
import { exitEntries, metExits } from "./met-exits.ts";
import type { ExitEntry, MetExit } from "./met-exits.ts";

/** @hime5 msch.upstream-exits.rule Rule that reports a deviation from upstream without a checkable exit condition. */
const RULE: RuleName = "upstream-exit";

/** @hime5 msch.upstream-exits.root-files Root files that hold upstream deviations, with how to read the deviations of each. */
const ROOT_FILES = [
  { name: "pnpm-workspace.yaml", deviationsOf: workspaceDeviations },
  { name: "Cargo.toml", deviationsOf: cargoDeviations },
] as const;

/** @hime5 msch.upstream-exits.reason Why every deviation from upstream needs an exit condition. */
const REASON =
  "Every deviation from an upstream package is temporary, and the comment says when to go back to the official package so that msch exits can tell.";

/** @hime5 msch.upstream-exits.stray Tells a person to move an exit comment that is not on a deviation entry. */
const STRAY =
  "An exit condition belongs at the end of the line of an overrides, patchedDependencies, packageExtensions or [patch] entry. Move it there or delete it.";

interface ReadFile {
  readonly file: string;
  readonly source: string;
  readonly deviations: Deviations;
}

const messageFor = (
  entry: DeviationEntry,
  exitText: Option.Option<string>,
): Option.Option<string> => {
  if (Option.isNone(exitText)) {
    return Option.some(
      `${entry.section} entry ${entry.key} has no exit condition. ${REASON} Add \`# exit: <condition>\` at the end of the line, where the condition is ${GRAMMAR}.`,
    );
  }
  const conditions = parseCondition(exitText.value);
  if (Option.isNone(conditions)) {
    return Option.some(
      `The exit condition \`${exitText.value}\` of ${entry.key} is not one msch exits can check. Write ${GRAMMAR}.`,
    );
  }
  if (entry.section !== "overrides" && pipe(conditions.value, Arr.some(isUnused))) {
    return Option.some(
      `\`unused\` is checked only for overrides, by the unused-override and removable-override checks. Give ${entry.key} a condition on a release or an issue.`,
    );
  }
  return Option.none();
};

const entryProblems = (read: ReadFile): readonly Problem[] => {
  const comments = commentsByLine(read.deviations.comments);
  return pipe(
    read.deviations.entries,
    Arr.flatMap((entry) => {
      const exitText = pipe(
        HashMap.get(comments, entry.line),
        Option.flatMap(({ text }) => exitTextOf(text)),
      );
      return pipe(
        messageFor(entry, exitText),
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

const readRootFiles = Effect.fn("readRootFiles")(function* readRootFiles(root: string) {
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
export const checkUpstreamExits = Effect.fn("checkUpstreamExits")(function* checkUpstreamExits(
  root: string,
) {
  const read = yield* readRootFiles(root);
  return pipe(
    read,
    Arr.flatMap((file) => [...entryProblems(file), ...strayProblems(file)]),
  );
});

/** @internal */
export interface FileExit {
  readonly file: string;
  readonly met: MetExit;
}

/** @internal */
export const upstreamExitsMet = Effect.fn("upstreamExitsMet")(function* upstreamExitsMet(
  root: string,
) {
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
