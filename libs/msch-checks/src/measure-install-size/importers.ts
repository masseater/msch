import type { publicEntriesOf } from "@r_masseater/msch-workspace/package";
import { typeScriptCompiler } from "@r_masseater/repo-kit/project";
import { Array as Arr, Effect, HashMap, HashSet, Option, pipe } from "effect";

import { packagesByEntry } from "./import-graph.ts";

type PublicEntryRef = ReturnType<typeof publicEntriesOf>[number];

/** @internal */
export const importersOf = Effect.fn(function* importersOf({
  directory,
  entries,
}: {
  readonly directory: string;
  readonly entries: readonly PublicEntryRef[];
}) {
  const compiler = yield* typeScriptCompiler;
  const sources = pipe(
    entries,
    Arr.map((entry) => entry.source),
    Arr.dedupe,
  );
  const byEntry = yield* packagesByEntry(compiler.api, directory, sources);
  const reached = HashMap.fromIterable(byEntry);
  return (name: string): readonly string[] =>
    pipe(
      entries,
      Arr.filter((entry) =>
        pipe(HashMap.get(reached, entry.source), Option.exists(HashSet.has(name))),
      ),
      Arr.map((entry) => entry.label),
      Arr.dedupe,
    );
}, Effect.scoped);
