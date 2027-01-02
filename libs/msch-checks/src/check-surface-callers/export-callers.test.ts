import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as Arr, Predicate, String as Str, pipe } from "effect";
import { constantFrom, record } from "fast-check";

import type { TextFile } from "./caller-texts.ts";
import { exportProblems } from "./export-callers.ts";

/** @hime5 msch.test.export-callers.runs */
const RUNS = 100;

/** @hime5 msch.test.export-callers.replay-seed */
const REPLAY_SEED = 1;

/** @hime5 msch.test.export-callers.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [REPLAY_SEED];

/** @hime5 msch.test.export-callers.authority */
const AUTHORITY = "libs/msch/src/check-surface-callers/export-callers.ts and repository#2281";

/** @hime5 msch.test.export-callers.kit */
const KIT = {
  directory: "libs/kit",
  manifest: {
    name: "@fixture/kit",
    private: true,
    exports: {
      "./styles.css": "./src/styles.css",
      "./effect-ui/jsx-runtime": "./src/jsx-runtime.ts",
      "./testing": "./src/testing.ts",
      "./heading": { types: "./src/heading.d.ts", default: "./src/heading.tsx" },
    },
  },
};

/** @hime5 msch.test.export-callers.styles-files */
const STYLES_FILES: Readonly<Record<string, TextFile>> = {
  "own-test": {
    file: "libs/kit/src/styles.test.ts",
    text: 'import css from "@fixture/kit/styles.css?url";',
  },
  "external-query": {
    file: "apps/site/src/head.ts",
    text: 'import css from "@fixture/kit/styles.css?url";',
  },
};

/** @hime5 msch.test.export-callers.jsx-files */
const JSX_FILES: Readonly<Record<string, TextFile>> = {
  "tsconfig-types": {
    file: "apps/site/tsconfig.json",
    text: '{ "types": ["@fixture/kit/effect-ui"] }',
  },
  "tsconfig-jsx": {
    file: "apps/site/tsconfig.json",
    text: '{ "compilerOptions": { "jsxImportSource": "@fixture/kit/effect-ui" } }',
  },
};

/** @hime5 msch.test.export-callers.testing-files */
const TESTING_FILES: Readonly<Record<string, TextFile>> = {
  "own-test": {
    file: "libs/kit/src/testing.test.ts",
    text: 'import "@fixture/kit/testing";',
  },
  "external-test": {
    file: "apps/site/src/db.test.fixture.ts",
    text: 'import { makeD1 } from "@fixture/kit/testing";',
  },
};

/** @hime5 msch.test.export-callers.heading-files */
const HEADING_FILES: Readonly<Record<string, TextFile>> = {
  "own-doc": {
    file: "libs/kit/AGENTS.md",
    text: "See libs/kit/src/heading.tsx.",
  },
  "external-code": {
    file: "apps/site/vite.config.ts",
    text: 'entry: "libs/kit/src/heading.tsx"',
  },
  "external-doc": {
    file: ".agents/skills/build-ui/SKILL.md",
    text: "Use [Heading](github:owner/repo/libs/kit/src/heading.tsx#Heading).",
  },
};

/** @hime5 msch.test.export-callers.plan */
interface CallerPlan {
  readonly stylesCaller: string;
  readonly jsxCaller: string;
  readonly testingCaller: string;
  readonly headingCaller: string;
}

const JOIN = Arr.join("/");

const observedAt = (observations: readonly Observation[], checkpoint: string): unknown => {
  for (const entry of observations) {
    if (entry.checkpoint === checkpoint) {
      return entry.value;
    }
  }
  return { missingCheckpoint: checkpoint };
};

const corpusOf = (plan: CallerPlan): readonly TextFile[] => {
  const candidates = [
    STYLES_FILES[plan.stylesCaller],
    JSX_FILES[plan.jsxCaller],
    TESTING_FILES[plan.testingCaller],
    HEADING_FILES[plan.headingCaller],
  ];
  const corpus: TextFile[] = [];
  for (const entry of candidates) {
    if (Predicate.isNotUndefined(entry)) {
      corpus.push(entry);
    }
  }
  return corpus;
};

oracleProperty({
  id: "msch.check-surface-callers.export-problems",
  owns: ["src/check-surface-callers/export-callers.ts#exportProblems"],
  law: {
    statement:
      "exportProblems reports every exported subpath except those called by an external specifier import (including bundler queries), a tsconfig jsxImportSource pointing to a jsx-runtime base, another package's test file, or an external markdown document linking the export target; own tests, own documents, non-jsx tsconfig entries, and non-doc target paths do not count.",
    authority: AUTHORITY,
    limits:
      "Evaluated on generated caller combinations across the four fixture subpaths (styles.css, effect-ui/jsx-runtime, testing, heading).",
  },
  histories: {
    arbitrary: record({
      stylesCaller: constantFrom("none", "own-test", "external-query"),
      jsxCaller: constantFrom("none", "tsconfig-types", "tsconfig-jsx"),
      testingCaller: constantFrom("none", "own-test", "external-test"),
      headingCaller: constantFrom("none", "own-doc", "external-code", "external-doc"),
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => {
    const uncalled: string[] = [];
    if (plan.jsxCaller !== "tsconfig-jsx") {
      uncalled.push("@fixture/kit/effect-ui/jsx-runtime");
    }
    if (plan.headingCaller !== "external-doc") {
      uncalled.push("@fixture/kit/heading");
    }
    if (plan.stylesCaller !== "external-query") {
      uncalled.push("@fixture/kit/styles.css");
    }
    if (plan.testingCaller !== "external-test") {
      uncalled.push("@fixture/kit/testing");
    }
    return { uncalled };
  },
  driver: (plan, observe) => {
    const corpus = corpusOf(plan);
    const reported = Arr.sort(
      pipe(
        exportProblems({ root: "/repo", join: JOIN, corpus, owner: KIT }),
        Arr.map(({ message }) => pipe(message, Str.split(" is "), Arr.headNonEmpty)),
      ),
      Str.Order,
    );
    observe("uncalled", [...reported]);
  },
  check: (_plan, observations, expected): Verdict =>
    differs(
      "uncalled",
      "uncalled exported subpaths match caller rules",
      observedAt(observations, "uncalled"),
      expected.uncalled,
    ) ?? pass,
});
