import { Array as Arr, Option, Order, pipe } from "effect";
import { dual } from "effect/Function";

import type { Unit } from "./units.ts";

/** Workspaces checked together in one run, with their total number of source files. */
interface Batch {
  readonly units: readonly Unit[];
  readonly sources: number;
}

/**
 * Argument count of the data-first form, so the batching function can also be called data-last.
 * @hime5 msch.batches.arity
 */
const ARITY = 2;

/**
 * Starting point of batching before any unit is placed.
 * @hime5 msch.batches.no-batches
 */
const NO_BATCHES: readonly Batch[] = [];

/**
 * Batch without units or sources, opened when a unit fits no existing batch.
 * @hime5 msch.batches.empty-batch
 */
const EMPTY_BATCH: Batch = { units: [], sources: 0 };

/** Orders units from the most source files to the fewest so large units are placed first. */
const bySourcesDescending = Order.mapInput(Order.flip(Order.Number), (unit: Unit) => unit.sources);

/** Orders units alphabetically to break ties between units of the same size. */
const byName = Order.mapInput(Order.String, (unit: Unit) => unit.name);

/** Puts a unit into a batch and adds its sources to the total. */
const added = (batch: Batch, unit: Unit): Batch => ({
  units: [...batch.units, unit],
  sources: batch.sources + unit.sources,
});

/** Puts a unit into the batch at an index. */
const joined = (batches: readonly Batch[], unit: Unit, index: number): readonly Batch[] =>
  pipe(
    Arr.modify(batches, index, (batch) => added(batch, unit)),
    Option.getOrElse(() => batches),
  );

/** Puts a unit into the first batch with room under the limit, or opens a new batch. */
const placed = (batches: readonly Batch[], unit: Unit, limit: number): readonly Batch[] =>
  pipe(
    batches,
    Arr.findFirstIndex((batch) => batch.sources + unit.sources <= limit),
    Option.match({
      onNone: () => [...batches, added(EMPTY_BATCH, unit)],
      onSome: (index) => joined(batches, unit, index),
    }),
  );

/** Places units one by one into batches under the limit. */
const filled = (
  batches: readonly Batch[],
  units: readonly Unit[],
  limit: number,
): readonly Batch[] =>
  Arr.matchLeft(units, {
    onEmpty: () => batches,
    onNonEmpty: (unit, rest) => filled(placed(batches, unit, limit), rest, limit),
  });

/** Groups units into batches of at most a limit of sources, placing large units first. */
const batched = (units: readonly Unit[], limit: number): readonly (readonly Unit[])[] => {
  const ordered = pipe(units, Arr.sortBy(bySourcesDescending, byName));
  return pipe(
    filled(NO_BATCHES, ordered, limit),
    Arr.map((batch) => batch.units),
  );
};

/**
 * Splits units into batches whose source counts stay within a limit, so each check run stays small.
 * @internal
 */
export const batchesOf: {
  (limit: number): (units: readonly Unit[]) => readonly (readonly Unit[])[];
  (units: readonly Unit[], limit: number): readonly (readonly Unit[])[];
} = dual(ARITY, batched);
