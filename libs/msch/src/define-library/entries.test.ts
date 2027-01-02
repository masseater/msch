import type { optionalPeerNames } from "@r_masseater/pnpm-files";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Record as Rec } from "effect";
import { boolean, constantFrom, record } from "fast-check";

import { entriesOf } from "./entries.ts";

type PackageJson = Parameters<typeof optionalPeerNames>[0];

/** @hime5 msch.test.entries.runs */
const RUNS = 100;

/** @hime5 msch.test.entries.vacant */
const VACANT = 0;

/** @hime5 msch.test.entries.replay-seed */
const REPLAY_SEED = 1;

/** @hime5 msch.test.entries.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [REPLAY_SEED];

/** @hime5 msch.test.entries.authority */
const AUTHORITY = "libs/msch/src/define-library/entries.ts and repository#2281";

/** @hime5 msch.test.entries.subpaths */
const SUBPATHS: readonly string[] = ["mapped-import/mapper", "utils", "cli/run"];

/** @hime5 msch.test.entries.source-extensions */
const SOURCE_EXTENSIONS: readonly string[] = [".ts", ".tsx", ".mts", ".cts"];

/** @hime5 msch.test.entries.second-conditions */
const SECOND_CONDITIONS: readonly string[] = ["default", "node", "worker"];

/** @hime5 msch.test.entries.bin-names */
const BIN_NAMES: readonly string[] = ["tool", "cli", "msch"];

/** @hime5 msch.test.entries.entry-shape */
interface ExpectedEntry {
  readonly key: string;
  readonly name: string;
  readonly source: string;
}

/** @hime5 msch.test.entries.plan */
interface EntriesPlan {
  readonly hasRoot: boolean;
  readonly subpath: string;
  readonly subpathExt: string;
  readonly includeAssets: boolean;
  readonly hasConditional: boolean;
  readonly secondCondition: string;
  readonly conditionalSameTarget: boolean;
  readonly binName: string;
  readonly includeSharedBin: boolean;
  readonly includeUniqueBin: boolean;
  readonly includeNonSourceBin: boolean;
}

const observedAt = (observations: readonly Observation[], checkpoint: string): unknown => {
  for (const entry of observations) {
    if (entry.checkpoint === checkpoint) {
      return entry.value;
    }
  }
  return { missingCheckpoint: checkpoint };
};

const expectedExportEntries = (plan: EntriesPlan): readonly ExpectedEntry[] => {
  const entries: ExpectedEntry[] = [];
  if (plan.hasRoot) {
    entries.push({ key: ".", name: "index", source: "src/index.ts" });
  }
  entries.push({
    key: `./${plan.subpath}`,
    name: plan.subpath,
    source: `src/subpath${plan.subpathExt}`,
  });
  if (plan.hasConditional) {
    entries.push({ key: "./kit", name: "kit", source: "src/browser.ts" });
    if (!plan.conditionalSameTarget) {
      entries.push({
        key: "./kit",
        name: `kit.${plan.secondCondition}`,
        source: "src/node.ts",
      });
    }
  }
  return entries;
};

const expectedBinEntries = (
  plan: EntriesPlan,
  exported: readonly ExpectedEntry[],
): readonly ExpectedEntry[] => {
  const exportedSources = new Set<string>();
  for (const entry of exported) {
    exportedSources.add(entry.source);
  }
  const bins: ExpectedEntry[] = [];
  if (plan.includeUniqueBin) {
    bins.push({ key: plan.binName, name: plan.binName, source: `bin/${plan.binName}.ts` });
  }
  if (plan.includeSharedBin && !exportedSources.has("src/index.ts")) {
    bins.push({ key: "shared", name: "shared", source: "src/index.ts" });
  }
  return bins;
};

const conditionalExportOf = (plan: EntriesPlan): Readonly<Record<string, string>> => {
  if (plan.conditionalSameTarget) {
    return { browser: "./src/browser.ts", [plan.secondCondition]: "./src/browser.ts" };
  }
  return { browser: "./src/browser.ts", [plan.secondCondition]: "./src/node.ts" };
};

const optionalExportsOf = (plan: EntriesPlan): Record<string, unknown> => {
  const extra: Record<string, unknown> = {};
  if (plan.includeAssets) {
    extra["./styles.css"] = "./src/styles.css";
    extra["./package.json"] = "./package.json";
    extra["./types"] = "./src/types.d.ts";
  }
  if (plan.hasConditional) {
    extra["./kit"] = conditionalExportOf(plan);
  }
  return extra;
};

const buildExportsMap = (plan: EntriesPlan): Record<string, unknown> => {
  const exportsMap: Record<string, unknown> = {
    [`./${plan.subpath}`]: `./src/subpath${plan.subpathExt}`,
  };
  if (plan.hasRoot) {
    return { ".": "./src/index.ts", ...exportsMap, ...optionalExportsOf(plan) };
  }
  return { ...exportsMap, ...optionalExportsOf(plan) };
};

const buildBinMap = (plan: EntriesPlan): Record<string, string> => {
  const binMap: Record<string, string> = {};
  if (plan.includeUniqueBin) {
    binMap[plan.binName] = `./bin/${plan.binName}.ts`;
  }
  if (plan.includeSharedBin) {
    binMap["shared"] = "./src/index.ts";
  }
  if (plan.includeNonSourceBin) {
    binMap["script"] = "./bin/script.js";
  }
  return binMap;
};

const buildManifest = (plan: EntriesPlan): PackageJson => {
  const exportsMap = buildExportsMap(plan);
  const binMap = buildBinMap(plan);
  if (Rec.keys(binMap).length > VACANT) {
    return { exports: exportsMap, bin: binMap };
  }
  return { exports: exportsMap };
};

oracleProperty({
  id: "msch.define-library.entries-of",
  owns: ["src/define-library/entries.ts#entriesOf"],
  law: {
    statement:
      "entriesOf names the root export index and subpath exports by their subpath, ignores non-source assets, suffixes subsequent distinct conditional export targets with their condition name, and appends only source bins whose target is not already exported.",
    authority: AUTHORITY,
    limits:
      "Evaluated on generated package manifests combining root, subpath, asset, conditional, and bin entries.",
  },
  histories: {
    arbitrary: record({
      hasRoot: boolean(),
      subpath: constantFrom(...SUBPATHS),
      subpathExt: constantFrom(...SOURCE_EXTENSIONS),
      includeAssets: boolean(),
      hasConditional: boolean(),
      secondCondition: constantFrom(...SECOND_CONDITIONS),
      conditionalSameTarget: boolean(),
      binName: constantFrom(...BIN_NAMES),
      includeSharedBin: boolean(),
      includeUniqueBin: boolean(),
      includeNonSourceBin: boolean(),
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => {
    const exported = expectedExportEntries(plan);
    return { entries: [...exported, ...expectedBinEntries(plan, exported)] };
  },
  driver: (plan, observe) => {
    observe("entries", [...entriesOf(buildManifest(plan))]);
  },
  check: (_plan, observations, expected): Verdict =>
    differs(
      "entries",
      "library entries derived from manifest",
      observedAt(observations, "entries"),
      expected.entries,
    ) ?? pass,
});
