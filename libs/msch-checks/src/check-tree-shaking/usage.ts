import type { publicEntriesOf } from "@r_masseater/msch-workspace/package";
import { isBinEntry } from "@r_masseater/msch-workspace/package";
import { Array as Arr, Effect, Option, pipe } from "effect";

import { always, keptIn } from "./consumer-bundle.ts";
import type { BundleInput, BundleScope, Kept } from "./consumer-bundle.ts";
import { listedEntriesOf } from "./manifest.ts";
import type { Declared } from "./manifest.ts";

type PublicEntry = ReturnType<typeof publicEntriesOf>[number];

/** @hime5 msch-checks.tree-shaking.used-entry */
export interface Used extends Kept {
  readonly entry: PublicEntry;
}

const inputOf = (entry: PublicEntry): BundleInput => {
  if (isBinEntry(entry)) {
    return { kind: "program", file: entry.source };
  }
  return {
    kind: "consumer",
    consumer: { entry: entry.source, member: Option.none<string>() },
  };
};

export const usedBy = Effect.fn(function* usedBy(scope: BundleScope, entry: PublicEntry) {
  const kept = yield* keptIn(scope, inputOf(entry), always);
  return {
    entry,
    packages: kept.packages,
    startup: kept.startup,
    modules: kept.modules,
  } satisfies Used;
});

/** @hime5 msch.usage.scan */
export interface Scan {
  readonly used: readonly Used[];
  readonly declared: Declared;
}

export const modulesToScan = ({ used, declared }: Scan): readonly string[] => {
  const listed = listedEntriesOf(declared.declaration);
  return pipe(
    used,
    Arr.filter(({ entry }) => !isBinEntry(entry)),
    Arr.flatMap(({ modules }) => modules),
    Arr.dedupe,
    Arr.filter((module) => !listed.has(module)),
  );
};
