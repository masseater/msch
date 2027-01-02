import type { optionalPeerNames } from "@r_masseater/pnpm-files";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as Arr, Boolean as Bool, Record as Rec, String as Str, pipe } from "effect";
import { boolean, record } from "fast-check";

import { platformNodeDependencyProblems } from "./platform-node-dependency.ts";

type PackageJson = Parameters<typeof optionalPeerNames>[0];

/** @hime5 msch.test.platform-node-dependency.runs */
const RUNS = 100;

/** @hime5 msch.test.platform-node-dependency.replay-seed */
const REPLAY_SEED = 1;

/** @hime5 msch.test.platform-node-dependency.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [REPLAY_SEED];

/** @hime5 msch.test.platform-node-dependency.authority */
const AUTHORITY = "libs/msch/AGENTS.md";

/** @hime5 msch.test.platform-node-dependency.plan */
interface Plan {
  readonly inDependencies: boolean;
  readonly inOptionalDependencies: boolean;
  readonly inPeerDependencies: boolean;
  readonly inDevDependencies: boolean;
  readonly peerOptional: boolean;
  readonly hasSharedPeer: boolean;
}

/** @hime5 msch.test.platform-node-dependency.plan-arb */
const planArb = record({
  inDependencies: boolean(),
  inOptionalDependencies: boolean(),
  inPeerDependencies: boolean(),
  inDevDependencies: boolean(),
  peerOptional: boolean(),
  hasSharedPeer: boolean(),
});

const observedAt = (observations: readonly Observation[], checkpoint: string): unknown => {
  for (const entry of observations) {
    if (entry.checkpoint === checkpoint) {
      return entry.value;
    }
  }
  return { missingCheckpoint: checkpoint };
};

const optionalSection = (enabled: boolean, range: string): Readonly<Record<string, string>> =>
  Bool.match(enabled, {
    onTrue: () => ({ "@effect/platform-node": range }),
    onFalse: () => ({}),
  });

const manifestOf = (plan: Plan): PackageJson => {
  const peerDependencies: Record<string, string> = { effect: "^4.1.0" };
  if (plan.inPeerDependencies) {
    peerDependencies["@effect/platform-node"] = "^4.1.0";
  }
  if (plan.hasSharedPeer) {
    peerDependencies["@effect/platform-node-shared"] = "^4.1.0";
  }
  const peerDependenciesMeta = Bool.match(plan.inPeerDependencies && plan.peerOptional, {
    onTrue: () => ({ "@effect/platform-node": { optional: true } }),
    onFalse: () => ({}),
  });
  return {
    name: "@r_masseater/example",
    publishConfig: {},
    dependencies: optionalSection(plan.inDependencies, "^4.1.0"),
    optionalDependencies: optionalSection(plan.inOptionalDependencies, "^4.1.0"),
    devDependencies: optionalSection(plan.inDevDependencies, "catalog:"),
    peerDependencies,
    peerDependenciesMeta,
  };
};

const formatRecord = (entries: Readonly<Record<string, string>> | undefined): string =>
  pipe(
    Rec.toEntries(entries ?? {}),
    Arr.map(([key, value]) => `"${key}": "${value}"`),
    Arr.join(", "),
  );

const sourceOf = (manifest: PackageJson): string =>
  Arr.join(
    [
      "{",
      '  "name": "@r_masseater/example",',
      '  "publishConfig": {},',
      `  "dependencies": { ${formatRecord(manifest.dependencies)} },`,
      `  "optionalDependencies": { ${formatRecord(manifest.optionalDependencies)} },`,
      `  "devDependencies": { ${formatRecord(manifest.devDependencies)} },`,
      `  "peerDependencies": { ${formatRecord(manifest.peerDependencies)} }`,
      "}",
    ],
    "\n",
  );

const maybeSection = (enabled: boolean, name: string): readonly string[] =>
  Bool.match(enabled, { onTrue: () => [name], onFalse: () => [] });

const expectedSectionsOf = (plan: Plan): readonly string[] => [
  ...maybeSection(plan.inDependencies, "dependencies"),
  ...maybeSection(plan.inPeerDependencies, "peerDependencies"),
  ...maybeSection(plan.inOptionalDependencies, "optionalDependencies"),
];

/** @hime5 msch.test.platform-node-dependency.dependencies-line */
const DEPENDENCIES_LINE = 4;

/** @hime5 msch.test.platform-node-dependency.optional-line */
const OPTIONAL_LINE = 5;

/** @hime5 msch.test.platform-node-dependency.peers-line */
const PEERS_LINE = 7;

const expectedLinesOf = (plan: Plan): readonly number[] => [
  ...Bool.match(plan.inDependencies, { onTrue: () => [DEPENDENCIES_LINE], onFalse: () => [] }),
  ...Bool.match(plan.inPeerDependencies, { onTrue: () => [PEERS_LINE], onFalse: () => [] }),
  ...Bool.match(plan.inOptionalDependencies, { onTrue: () => [OPTIONAL_LINE], onFalse: () => [] }),
];

const expectedRulesOf = (plan: Plan): readonly string[] =>
  pipe(
    expectedSectionsOf(plan),
    Arr.map(() => "platform-node-dependency"),
  );

const sectionFromMessage = (message: string): string => {
  if (Str.includes("in dependencies.")(message)) {
    return "dependencies";
  }
  if (Str.includes("in optionalDependencies.")(message)) {
    return "optionalDependencies";
  }
  if (Str.includes("in peerDependencies.")(message)) {
    return "peerDependencies";
  }
  return "other";
};

oracleProperty({
  id: "msch.check-published-manifest.platform-node-dependency",
  owns: ["src/check-published-manifest/platform-node-dependency.ts#platformNodeDependencyProblems"],
  law: {
    statement:
      "platformNodeDependencyProblems reports platform-node-dependency at the exact line of @effect/platform-node in dependencies, optionalDependencies, and peerDependencies (whether optional or required), while ignoring devDependencies and @effect/platform-node-shared.",
    authority: AUTHORITY,
    limits:
      "Evaluated on generated published manifests combining runtime sections, devDependencies, peerDependenciesMeta.optional, and @effect/platform-node-shared.",
  },
  histories: {
    arbitrary: planArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => ({
    rules: [...expectedRulesOf(plan)],
    sections: [...expectedSectionsOf(plan)],
    lines: [...expectedLinesOf(plan)],
  }),
  driver: (plan, observe) => {
    const manifest = manifestOf(plan);
    const source = sourceOf(manifest);
    const problems = platformNodeDependencyProblems({
      entry: { name: "libs/example/package.json", file: "/repo/libs/example/package.json" },
      source,
      manifest,
    });
    observe(
      "rules",
      pipe(
        problems,
        Arr.map(({ rule }) => rule),
      ),
    );
    observe(
      "sections",
      pipe(
        problems,
        Arr.map(({ message }) => sectionFromMessage(message)),
      ),
    );
    observe(
      "lines",
      pipe(
        problems,
        Arr.map(({ line }) => line),
      ),
    );
  },
  check: (_plan, observations, expected): Verdict =>
    differs(
      "rules",
      "each finding carries the platform-node-dependency rule id",
      observedAt(observations, "rules"),
      expected.rules,
    ) ??
    differs(
      "sections",
      "flagged sections match runtime sections containing @effect/platform-node",
      observedAt(observations, "sections"),
      expected.sections,
    ) ??
    differs(
      "lines",
      "flagged lines match the exact line of @effect/platform-node in each section",
      observedAt(observations, "lines"),
      expected.lines,
    ) ??
    pass,
});
