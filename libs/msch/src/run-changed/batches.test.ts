import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as Arr, Order, pipe } from "effect";
import { constantFrom, integer, record, uniqueArray } from "fast-check";

import { batchesOf } from "./batches.ts";
import type { Unit } from "./units.ts";

/** @hime5 msch.test.batches.runs */
const RUNS = 100;

/** @hime5 msch.test.batches.zero */
const ZERO = 0;

/** @hime5 msch.test.batches.one */
const ONE = 1;

/** @hime5 msch.test.batches.min-limit */
const MIN_LIMIT = 5;

/** @hime5 msch.test.batches.max-limit */
const MAX_LIMIT = 20;

/** @hime5 msch.test.batches.max-sources */
const MAX_SOURCES = 30;

/** @hime5 msch.test.batches.max-units */
const MAX_UNITS = 8;

/** @hime5 msch.test.batches.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [ONE];

/** @hime5 msch.test.batches.authority */
const AUTHORITY = "libs/msch/src/run-changed/batches.ts and repository#2281";

/** @hime5 msch.test.batches.unit-names */
const UNIT_NAMES: readonly string[] = [
  "alpha",
  "bravo",
  "charlie",
  "delta",
  "echo",
  "foxtrot",
  "golf",
  "hotel",
];

/** @hime5 msch.test.batches.field-check */
interface FieldCheck {
  readonly observations: readonly Observation[];
  readonly checkpoint: string;
  readonly law: string;
  readonly expected: unknown;
}

/** @hime5 msch.test.batches.unit-spec */
interface UnitSpec {
  readonly name: string;
  readonly sources: number;
}

/** @hime5 msch.test.batches.model-batch */
interface ModelBatch {
  readonly names: readonly string[];
  readonly total: number;
}

/** @hime5 msch.test.batches.unit-spec-arb */
const unitSpecArb = record({
  name: constantFrom(...UNIT_NAMES),
  sources: integer({ min: ONE, max: MAX_SOURCES }),
});

/** @hime5 msch.test.batches.spec-order */
const specOrder = Order.combine(
  Order.mapInput(Order.flip(Order.Number), (spec: UnitSpec) => spec.sources),
  Order.mapInput(Order.String, (spec: UnitSpec) => spec.name),
);

const observedAt = (observations: readonly Observation[], checkpoint: string): unknown => {
  for (const entry of observations) {
    if (entry.checkpoint === checkpoint) {
      return entry.value;
    }
  }
  return { missingCheckpoint: checkpoint };
};

const checkField = ({ observations, checkpoint, law, expected }: FieldCheck): Verdict =>
  differs(checkpoint, law, observedAt(observations, checkpoint), expected) ?? pass;

const combineVerdicts = (verdicts: readonly Verdict[]): Verdict => {
  for (const verdict of verdicts) {
    if (verdict.kind === "violation") {
      return verdict;
    }
  }
  return pass;
};

const insertIntoFirstFit = (
  placed: readonly ModelBatch[],
  spec: UnitSpec,
  limit: number,
): readonly ModelBatch[] => {
  const next: ModelBatch[] = [];
  let inserted = false;
  for (const batch of placed) {
    if (!inserted && batch.total + spec.sources <= limit) {
      next.push({ names: [...batch.names, spec.name], total: batch.total + spec.sources });
      inserted = true;
    } else {
      next.push(batch);
    }
  }
  if (!inserted) {
    next.push({ names: [spec.name], total: spec.sources });
  }
  return next;
};

const modelBatches = (
  specs: readonly UnitSpec[],
  limit: number,
): readonly (readonly string[])[] => {
  const sorted = pipe(specs, Arr.sortBy(specOrder));
  let placed: readonly ModelBatch[] = [];
  for (const spec of sorted) {
    placed = insertIntoFirstFit(placed, spec, limit);
  }
  return pipe(
    placed,
    Arr.map((batch) => batch.names),
  );
};

const toUnit = (spec: UnitSpec): Unit => ({
  name: spec.name,
  paths: [spec.name],
  key: `key-${spec.name}`,
  sources: spec.sources,
});

const batchNamesOf = (batches: readonly (readonly Unit[])[]): readonly (readonly string[])[] =>
  pipe(
    batches,
    Arr.map((batch) =>
      pipe(
        batch,
        Arr.map((unit) => unit.name),
      ),
    ),
  );

oracleProperty({
  id: "msch.run-changed.batches-first-fit-decreasing",
  owns: ["src/run-changed/batches.ts#batchesOf"],
  law: {
    statement:
      "batchesOf orders units by sources descending then name ascending, placing each unit in the earliest batch whose total stays within limit (or starting a new batch, including a dedicated batch for oversized units), and returns no batches for no units.",
    authority: AUTHORITY,
    limits: "Evaluated on up to 8 uniquely named units with source counts 1..30 and limits 5..20.",
  },
  histories: {
    arbitrary: record({
      specs: uniqueArray(unitSpecArb, {
        selector: (spec) => spec.name,
        minLength: ZERO,
        maxLength: MAX_UNITS,
      }),
      limit: integer({ min: MIN_LIMIT, max: MAX_LIMIT }),
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => ({
    batches: modelBatches(plan.specs, plan.limit),
    totalUnits: plan.specs.length,
  }),
  driver: (plan, observe) => {
    const units = pipe(plan.specs, Arr.map(toUnit));
    const batchNames = batchNamesOf(batchesOf(units, plan.limit));
    let totalUnits = ZERO;
    for (const batch of batchNames) {
      totalUnits += batch.length;
    }
    observe("batches", batchNames);
    observe("totalUnits", totalUnits);
  },
  check: (_plan, observations, expected) =>
    combineVerdicts([
      checkField({
        observations,
        checkpoint: "batches",
        law: "first-fit decreasing batch assignment",
        expected: expected.batches,
      }),
      checkField({
        observations,
        checkpoint: "totalUnits",
        law: "every unit appears in exactly one batch",
        expected: expected.totalUnits,
      }),
    ]),
});
