import { Array as Arr, Effect, Option, pipe } from "effect";

import type { Change } from "./added-files.ts";
import { fillInputs } from "./fill-inputs.ts";
import type { Known } from "./fill-inputs.ts";
import { pinnedCatalog } from "./pinned-catalog.ts";
import type { PinnedServices } from "./pinned-catalog.ts";
import { agreedValues, callsIn } from "./served-inputs.ts";
import type { Catalog } from "./served-inputs.ts";

/** @hime5 msch.fill-plan.written @internal */
export type Written = Pick<Change, "file" | "source">;

/** @internal */
export const knownOf = (
  root: string,
  sources: readonly Written[],
): Effect.Effect<Known, never, PinnedServices> =>
  pinnedCatalog(root).pipe(
    Effect.map((catalog): Known => ({
      catalog: Option.getOrElse(catalog, (): Catalog => ({})),
      own: agreedValues(
        pipe(
          sources,
          Arr.flatMap(({ source }) => callsIn(source)),
          Arr.filter(({ pinned }) => pinned),
        ),
      ),
    })),
  );

/** @internal */
export const filledWith =
  (known: Known) =>
  <Found extends Written>(found: Found): Found => ({
    ...found,
    source: fillInputs(found.source, known),
  });

/** @internal */
export const writesOf = (
  originals: readonly Written[],
  changes: readonly Written[],
  known: Known,
): readonly Written[] => {
  const finals = new Map(
    pipe(
      changes,
      Arr.map(({ file, source }) => [file, source] as const),
    ),
  );
  const existing = new Set(
    pipe(
      originals,
      Arr.map(({ file }) => file),
    ),
  );
  const created = pipe(
    changes,
    Arr.filter(({ file }) => !existing.has(file)),
    Arr.map(filledWith(known)),
  );
  return pipe(
    originals,
    Arr.filter(({ file, source }) => fillInputs(finals.get(file) ?? source, known) !== source),
    Arr.map(({ file, source }): Written => ({
      file,
      source: fillInputs(finals.get(file) ?? source, known),
    })),
    Arr.appendAll(created),
  );
};
