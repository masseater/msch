import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as Arr, String as Str, pipe } from "effect";
import { array, boolean, constantFrom, record, subarray } from "fast-check";

import { withCrateVersion, withLockedVersion } from "./crate-versions.ts";
import { withVersion } from "./json-field.ts";
import { describeRaises } from "./propose.ts";
import { followingRaises, isShipped, shippedMessages } from "./release-changes.ts";

/** @hime5 msch.test.propose.runs */
const RUNS = 100;

/** @hime5 msch.test.propose.zero */
const ZERO = 0;

/** @hime5 msch.test.propose.one */
const ONE = 1;

/** @hime5 msch.test.propose.max-commits */
const MAX_COMMITS = 5;

/** @hime5 msch.test.propose.max-files */
const MAX_FILES = 3;

/** @hime5 msch.test.propose.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [ONE];

/** @hime5 msch.test.propose.authority */
const AUTHORITY = "libs/msch/AGENTS.md";

/** @hime5 msch.test.propose.file-case */
interface FileCase {
  readonly path: string;
  readonly shipped: boolean;
  readonly inTargetPaths: boolean;
}

/** @hime5 msch.test.propose.file-cases */
const FILE_CASES: readonly FileCase[] = [
  { path: "libs/msch/src/a.ts", shipped: true, inTargetPaths: true },
  { path: "libs/shared/src/b.ts", shipped: true, inTargetPaths: true },
  { path: "libs/msch/src/a.test.ts", shipped: false, inTargetPaths: true },
  { path: "libs/msch/AGENTS.md", shipped: false, inTargetPaths: true },
  { path: "libs/msch-extra/src/a.ts", shipped: true, inTargetPaths: false },
  { path: "libs/mdlct/fixtures/intent/input/package.json", shipped: false, inTargetPaths: false },
  { path: "libs/mdlct/package.json", shipped: true, inTargetPaths: false },
];

/** @hime5 msch.test.propose.target-paths */
const TARGET_PATHS: readonly string[] = ["libs/msch", "libs/shared"];

/** @hime5 msch.test.propose.field-check */
interface FieldCheck {
  readonly observations: readonly Observation[];
  readonly checkpoint: string;
  readonly law: string;
  readonly expected: unknown;
}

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

/** @hime5 msch.test.propose.file-case-arb */
const fileCaseArb = constantFrom(...FILE_CASES);

/** @hime5 msch.test.propose.message-arb */
const messageArb = constantFrom(
  "feat(msch): add a check",
  "test(msch): cover it",
  "docs: guide",
  "fix(shared): bundled part",
);

/** @hime5 msch.test.propose.commit-arb */
const commitArb = record({
  message: messageArb,
  files: array(fileCaseArb, { minLength: ONE, maxLength: MAX_FILES }),
});

/** @hime5 msch.test.propose.shipped-plan-arb */
const shippedPlanArb = record({
  sampleFile: fileCaseArb,
  commits: array(commitArb, { minLength: ZERO, maxLength: MAX_COMMITS }),
});

/** @hime5 msch.test.propose.rewrite-plan-arb */
const rewritePlanArb = record({
  name: constantFrom("a", "tool", "y8"),
  from: constantFrom("0.1.0", "1.2.3"),
  to: constantFrom("0.2.0", "2.0.0"),
});

const formatGitRecord = (message: string, files: readonly string[]): string =>
  `\u001E${message}\n\u001F\n\n${Arr.join(files, "\n")}\n`;

oracleProperty({
  id: "msch.publish-workspace.shipped-files-and-messages",
  owns: [
    "src/publish-workspace/release-changes.ts#isShipped",
    "src/publish-workspace/release-changes.ts#shippedMessages",
  ],
  law: {
    statement:
      "isShipped excludes tests, docs, and fixture directories; shippedMessages keeps only commit messages that touch at least one shipped file inside the target paths.",
    authority: AUTHORITY,
    limits:
      "Evaluated on generated git log records over representative shipped, test, doc, fixture, and sibling-prefix paths.",
  },
  histories: {
    arbitrary: shippedPlanArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => ({
    shipped: plan.sampleFile.shipped,
    messages: pipe(
      plan.commits,
      Arr.filter((commit) =>
        pipe(
          commit.files,
          Arr.some((file) => file.shipped && file.inTargetPaths),
        ),
      ),
      Arr.map((commit) => commit.message),
    ),
  }),
  driver: (plan, observe) => {
    const log = pipe(
      plan.commits,
      Arr.map((commit) =>
        formatGitRecord(
          commit.message,
          pipe(
            commit.files,
            Arr.map((file) => file.path),
          ),
        ),
      ),
      Arr.join(""),
    );
    observe("shipped", isShipped(plan.sampleFile.path));
    observe("messages", [...shippedMessages(log, TARGET_PATHS)]);
  },
  check: (_plan, observations, expected) =>
    combineVerdicts([
      checkField({
        observations,
        checkpoint: "shipped",
        law: "isShipped file classification",
        expected: expected.shipped,
      }),
      checkField({
        observations,
        checkpoint: "messages",
        law: "shippedMessages commit filtering",
        expected: expected.messages,
      }),
    ]),
});

oracleProperty({
  id: "msch.publish-workspace.version-rewrites-and-raises",
  owns: [
    "src/publish-workspace/json-field.ts#withVersion",
    "src/publish-workspace/propose.ts#describeRaises",
    "src/publish-workspace/crate-versions.ts#withCrateVersion",
    "src/publish-workspace/crate-versions.ts#withLockedVersion",
  ],
  law: {
    statement:
      "withVersion updates only the top-level JSON version field, withCrateVersion updates only [package].version, withLockedVersion updates only the named crate in Cargo.lock, and describeRaises formats each raise as '- <name>: <from> → <to>'.",
    authority: AUTHORITY,
    limits:
      "Evaluated on generated crate/package names and distinct semver pairs with colliding dependency versions.",
  },
  histories: {
    arbitrary: rewritePlanArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => ({
    json: `{\n  "name": "${plan.name}",\n  "version": "${plan.to}",\n  "x": "${plan.from}"\n}\n`,
    crateToml: `[package]\nname = "${plan.name}"\nversion = "${plan.to}"\n\n[dependencies]\nb = "${plan.from}"\n`,
    crateLock: `[[package]]\nname = "${plan.name}b"\nversion = "${plan.from}"\n\n[[package]]\nname = "${plan.name}"\nversion = "${plan.to}"\n`,
    summary: `- ${plan.name}: ${plan.from} → ${plan.to}`,
  }),
  driver: (plan, observe) => {
    const jsonInput = `{\n  "name": "${plan.name}",\n  "version": "${plan.from}",\n  "x": "${plan.from}"\n}\n`;
    const tomlInput = `[package]\nname = "${plan.name}"\nversion = "${plan.from}"\n\n[dependencies]\nb = "${plan.from}"\n`;
    const lockInput = `[[package]]\nname = "${plan.name}b"\nversion = "${plan.from}"\n\n[[package]]\nname = "${plan.name}"\nversion = "${plan.from}"\n`;
    observe("json", withVersion(jsonInput, plan.to));
    observe("crateToml", withCrateVersion(tomlInput, { from: plan.from, to: plan.to }));
    observe("crateLock", withLockedVersion(lockInput, plan.name, { from: plan.from, to: plan.to }));
    observe(
      "summary",
      describeRaises([
        {
          name: plan.name,
          directory: `libs/${plan.name}`,
          from: plan.from,
          to: plan.to,
          manifest: { path: `libs/${plan.name}/package.json`, text: "" },
        },
      ]),
    );
  },
  check: (_plan, observations, expected) =>
    combineVerdicts([
      checkField({
        observations,
        checkpoint: "json",
        law: "withVersion updates only version field",
        expected: expected.json,
      }),
      checkField({
        observations,
        checkpoint: "crateToml",
        law: "withCrateVersion updates only package version",
        expected: expected.crateToml,
      }),
      checkField({
        observations,
        checkpoint: "crateLock",
        law: "withLockedVersion updates only matching crate",
        expected: expected.crateLock,
      }),
      checkField({
        observations,
        checkpoint: "summary",
        law: "describeRaises formatting",
        expected: expected.summary,
      }),
    ]),
});

/** @hime5 msch.test.propose.graph-names */
const GRAPH_NAMES: readonly string[] = ["@own/a", "@own/b", "@own/c", "@own/d"];

/** @hime5 msch.test.propose.graph-version */
const GRAPH_VERSION = "0.4.2";

/** @hime5 msch.test.propose.direct-version */
const DIRECT_VERSION = "0.5.0";

/** @hime5 msch.test.propose.following-version */
const FOLLOWING_VERSION = "0.4.3";

/** @hime5 msch.test.propose.graph-plan */
interface GraphPlan {
  readonly requires: readonly (readonly string[])[];
  readonly direct: readonly boolean[];
}

/** @hime5 msch.test.propose.graph-plan-arb */
const graphPlanArb = record({
  requires: array(subarray([...GRAPH_NAMES]), {
    minLength: GRAPH_NAMES.length,
    maxLength: GRAPH_NAMES.length,
  }),
  direct: array(boolean(), { minLength: GRAPH_NAMES.length, maxLength: GRAPH_NAMES.length }),
});

const requiredBy = (plan: GraphPlan, name: string): readonly string[] => {
  const found: string[] = [];
  for (const [index, requirer] of GRAPH_NAMES.entries()) {
    if ((plan.requires[index] ?? []).includes(name) && requirer !== name) {
      found.push(requirer);
    }
  }
  return found;
};

const reachedFrom = (plan: GraphPlan, start: ReadonlySet<string>): ReadonlySet<string> => {
  const grown = new Set(start);
  for (const name of start) {
    for (const requirer of requiredBy(plan, name)) {
      grown.add(requirer);
    }
  }
  if (grown.size === start.size) {
    return start;
  }
  return reachedFrom(plan, grown);
};

const expectedRaises = (plan: GraphPlan): readonly string[] => {
  const direct = new Set(
    pipe(
      GRAPH_NAMES,
      Arr.filter((_name, index) => plan.direct[index] === true),
    ),
  );
  const raised = Arr.map([...reachedFrom(plan, direct)], (name) => {
    if (direct.has(name)) {
      return `${name}@${DIRECT_VERSION}`;
    }
    return `${name}@${FOLLOWING_VERSION}`;
  });
  return Arr.sort(raised, Str.Order);
};

oracleProperty({
  id: "msch.publish-workspace.following-raises",
  owns: ["src/publish-workspace/release-changes.ts#followingRaises"],
  law: {
    statement:
      "followingRaises keeps every direct raise and adds a patch raise for each released package that requires a raised package through workspace:, repeated until no requirer is left, so a published package never names a stale exact version of its own scope.",
    authority: AUTHORITY,
    limits: "Evaluated on every requirement graph over four packages, cycles included.",
  },
  histories: { arbitrary: graphPlanArb, runs: RUNS, fixedSeeds: FIXED_SEEDS },
  model: (plan) => ({ raises: expectedRaises(plan) }),
  driver: (plan, observe) => {
    const released = pipe(
      GRAPH_NAMES,
      Arr.map((name, index) => ({
        file: `libs/${name}/package.json`,
        directory: `libs/${name}`,
        name,
        version: GRAPH_VERSION,
        text: "",
        depends: [],
        requires: plan.requires[index] ?? [],
      })),
    );
    const direct = pipe(
      GRAPH_NAMES,
      Arr.filter((_name, index) => plan.direct[index] === true),
      Arr.map((name) => ({
        name,
        directory: `libs/${name}`,
        from: GRAPH_VERSION,
        to: DIRECT_VERSION,
        manifest: { path: `libs/${name}/package.json`, text: "" },
      })),
    );
    const raised = Arr.map(followingRaises(released, direct), ({ name, to }) => `${name}@${to}`);
    observe("raises", Arr.sort(raised, Str.Order));
  },
  check: (_plan, observations, expected) =>
    checkField({
      observations,
      checkpoint: "raises",
      law: "followingRaises raises every requirer of a raised package",
      expected: expected.raises,
    }),
});
