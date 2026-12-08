import { Array as Arr, Effect, Option, pipe } from "effect";

import { isBinEntry } from "#/shared/package/index.ts";
import type { PublicEntry } from "#/shared/package/index.ts";

import { always, keptIn } from "./consumer-bundle.ts";
import type { BundleInput, BundleScope } from "./consumer-bundle.ts";
import type { Declared } from "./manifest.ts";

/** What one public entry's bundle imports, loads at startup and keeps as modules. */
export interface Used {
  readonly entry: PublicEntry;
  readonly packages: readonly string[];
  readonly startup: readonly string[];
  readonly modules: readonly string[];
}

/**
 * Bundles a program entry directly and a library entry through a consumer that imports all of it.
 */
const inputOf = (entry: PublicEntry): BundleInput => {
  if (isBinEntry(entry)) {
    return { kind: "program", file: entry.source };
  }
  return {
    kind: "consumer",
    consumer: { entry: entry.source, member: Option.none<string>() },
  };
};

/** Bundles an entry assuming every module is effectful and records what it keeps. */
export const usedBy = Effect.fn("usedBy")(function* usedBy(scope: BundleScope, entry: PublicEntry) {
  const kept = yield* keptIn(scope, inputOf(entry), always);
  return {
    entry,
    packages: kept.packages,
    startup: kept.startup,
    modules: kept.modules,
  } satisfies Used;
});

/** Entry usage with the sideEffects declaration, the input for choosing modules to scan. */
export interface Scan {
  readonly used: readonly Used[];
  readonly declared: Declared;
}

/**
 * Modules kept by library entries that sideEffects does not list, where a top-level effect would be
 * dropped.
 */
export const modulesToScan = ({ used, declared }: Scan): readonly string[] =>
  pipe(
    used,
    Arr.filter(({ entry }) => !isBinEntry(entry)),
    Arr.flatMap(({ modules }) => modules),
    Arr.dedupe,
    Arr.filter((module) => !declared.entries.has(module)),
  );
