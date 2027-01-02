import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { String as Str } from "effect";
import { boolean, constantFrom, record } from "fast-check";

import { exportsFor } from "./published-exports.ts";
import type { Publishing } from "./published-exports.ts";

/** @hime5 msch.test.published-exports.runs */
const RUNS = 100;

/** @hime5 msch.test.published-exports.start */
const START = 0;

/** @hime5 msch.test.published-exports.replay-seed */
const REPLAY_SEED = 1;

/** @hime5 msch.test.published-exports.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [REPLAY_SEED];

/** @hime5 msch.test.published-exports.authority */
const AUTHORITY = "libs/msch/src/define-library/published-exports.ts and repository#2281";

/** @hime5 msch.test.published-exports.ts-extension */
const TS_EXTENSION = ".ts";

/** @hime5 msch.test.published-exports.module-names */
const MODULE_NAMES: readonly string[] = ["index", "vite", "plugin", "client"];

/** @hime5 msch.test.published-exports.asset-names */
const ASSET_NAMES: readonly string[] = ["styles.css", "theme.css", "reset.css"];

/** @hime5 msch.test.published-exports.non-object-written */
const NON_OBJECT_WRITTEN: readonly (string | boolean)[] = [
  "./src/index.ts",
  "./dist/index.mjs",
  false,
];

/** @hime5 msch.test.published-exports.field-check */
interface FieldCheck {
  readonly observations: readonly Observation[];
  readonly checkpoint: string;
  readonly law: string;
  readonly expected: unknown;
}

/** @hime5 msch.test.published-exports.map-plan */
interface MapPlan {
  readonly isPublish: boolean;
  readonly rootName: string;
  readonly typesName: string;
  readonly assetName: string;
  readonly includeUnshipped: boolean;
  readonly includeManifest: boolean;
}

/** @hime5 msch.test.published-exports.publishing */
const publishing: Publishing = {
  built: (target) => {
    const inDist = Str.replace("./src/", "./dist/")(target);
    if (Str.endsWith(TS_EXTENSION)(inDist)) {
      return `${Str.slice(START, -TS_EXTENSION.length)(inDist)}.mjs`;
    }
    return inDist;
  },
  shipped: (target) => target === "./package.json" || Str.startsWith("./src/assets/")(target),
};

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

const writtenMapOf = (plan: MapPlan): Record<string, unknown> => {
  const written: Record<string, unknown> = {
    ".": `./src/${plan.rootName}.ts`,
    "./typed": { types: `./src/${plan.typesName}.ts` },
    "./styles.css": `./src/assets/${plan.assetName}`,
  };
  if (plan.includeUnshipped) {
    written["./native/*"] = "./native/*";
  }
  if (plan.includeManifest) {
    written["./package.json"] = "./package.json";
  }
  return written;
};

const publishedMapOf = (plan: MapPlan): Record<string, unknown> => {
  const published: Record<string, unknown> = {
    ".": `./dist/${plan.rootName}.mjs`,
    "./typed": { types: `./dist/${plan.typesName}.d.mts` },
    "./styles.css": `./src/assets/${plan.assetName}`,
  };
  if (plan.includeManifest) {
    published["./package.json"] = "./package.json";
  }
  return published;
};

oracleProperty({
  id: "msch.define-library.exports-for-non-object",
  owns: ["src/define-library/published-exports.ts#exportsFor"],
  law: {
    statement:
      "exportsFor returns generated exports unchanged whenever package.json does not write an export map object.",
    authority: AUTHORITY,
    limits: "Evaluated on non-object written exports under both publish and non-publish modes.",
  },
  histories: {
    arbitrary: record({
      entryName: constantFrom(...MODULE_NAMES),
      written: constantFrom(...NON_OBJECT_WRITTEN),
      isPublish: boolean(),
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => ({
    exports: { ".": `./dist/${plan.entryName}.mjs` },
  }),
  driver: (plan, observe) => {
    const generated = { ".": `./dist/${plan.entryName}.mjs` };
    observe(
      "exports",
      exportsFor({
        generated,
        written: plan.written,
        isPublish: plan.isPublish,
        publishing,
      }),
    );
  },
  check: (_plan, observations, expected) =>
    checkField({
      observations,
      checkpoint: "exports",
      law: "fallback to generated exports",
      expected: expected.exports,
    }),
});

oracleProperty({
  id: "msch.define-library.exports-for-map",
  owns: ["src/define-library/published-exports.ts#exportsFor"],
  law: {
    statement:
      "exportsFor keeps written source exports unchanged when isPublish is false, and when isPublish is true rewrites source targets to built outputs (using .d.mts for types conditions), keeps shipped assets and package.json, and drops unshipped targets.",
    authority: AUTHORITY,
    limits:
      "Evaluated on generated export maps containing source entries, types conditions, shipped assets, unshipped wildcards, and package.json.",
  },
  histories: {
    arbitrary: record({
      isPublish: boolean(),
      rootName: constantFrom(...MODULE_NAMES),
      typesName: constantFrom(...MODULE_NAMES),
      assetName: constantFrom(...ASSET_NAMES),
      includeUnshipped: boolean(),
      includeManifest: boolean(),
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => {
    if (!plan.isPublish) {
      return { exports: writtenMapOf(plan) };
    }
    return { exports: publishedMapOf(plan) };
  },
  driver: (plan, observe) => {
    observe(
      "exports",
      exportsFor({
        generated: {},
        written: writtenMapOf(plan),
        isPublish: plan.isPublish,
        publishing,
      }),
    );
  },
  check: (_plan, observations, expected) =>
    checkField({
      observations,
      checkpoint: "exports",
      law: "published export map transformation",
      expected: expected.exports,
    }),
});
