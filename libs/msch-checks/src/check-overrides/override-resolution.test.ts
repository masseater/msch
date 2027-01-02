import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as Arr, Option, Order, Predicate, Record as Rec, pipe } from "effect";
import { array, boolean, constant, constantFrom, oneof, record } from "fast-check";

import {
  advisoriesIn,
  judge,
  overrideKeysOf,
  peerIssuesIn,
  resolutionOf,
  withBaselineProbe,
  withoutOverride,
} from "./override-resolution.ts";

/** @hime5 msch.test.override-resolution.runs */
const RUNS = 100;
/** @hime5 msch.test.override-resolution.head-index */
const HEAD_INDEX = 0;

/** @hime5 msch.test.override-resolution.unchanged */
const UNCHANGED = 0;

/** @hime5 msch.test.override-resolution.lowest */
const LOWEST = 0;
/** @hime5 msch.test.override-resolution.replay-seed */
const REPLAY_SEED = 1;

/** @hime5 msch.test.override-resolution.at-least */
const AT_LEAST = 1;

/** @hime5 msch.test.override-resolution.after-head */
const AFTER_HEAD = 1;

/** @hime5 msch.test.override-resolution.step */
const STEP = 1;

/** @hime5 msch.test.override-resolution.changed-once */
const CHANGED_ONCE = 1;
/** @hime5 msch.test.override-resolution.most-entries */
const MOST_ENTRIES = 3;

/** @hime5 msch.test.override-resolution.probe-column */
const PROBE_COLUMN = 3;
/** @hime5 msch.test.override-resolution.lines-around-catalog */
const LINES_AROUND_CATALOG = 5;
/** @hime5 msch.test.override-resolution.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [REPLAY_SEED];
/** @hime5 msch.test.override-resolution.authority */
const AUTHORITY = "libs/msch/src/check-overrides/override-resolution.ts and repository#2281";
/** @hime5 msch.test.override-resolution.empty-strings */
const EMPTY_STRINGS: readonly string[] = [];
/** @hime5 msch.test.override-resolution.no-report */
const NO_REPORT: readonly string[] = ["no report"];
/** @hime5 msch.test.override-resolution.override-names */
const OVERRIDE_NAMES: readonly string[] = ["sharp@<0.35.5", "zod@<4.6.6", "vite@*"];
/** @hime5 msch.test.override-resolution.override-values */
const OVERRIDE_VALUES: readonly string[] = ["^0.35.5", "^4.6.7", "-"];
/** @hime5 msch.test.override-resolution.projects */
const PROJECTS: readonly string[] = ["apps/web", "libs/msch"];
/** @hime5 msch.test.override-resolution.peers */
const PEERS: readonly string[] = ["typescript", "react"];
/** @hime5 msch.test.override-resolution.parents */
const PARENTS: readonly { readonly name: string; readonly version: string }[] = [
  { name: "elysia", version: "1.0.0" },
  { name: "eden", version: "1.0.0" },
];
/** @hime5 msch.test.override-resolution.advisory-modules */
const ADVISORY_MODULES: readonly string[] = ["sharp", "lodash", "tar"];
/** @hime5 msch.test.override-resolution.advisory-ids */
const ADVISORY_IDS: readonly string[] = ["GHSA-rgj7-g3m4-5g8c", "GHSA-aaaa-bbbb-cccc"];
/** @hime5 msch.test.override-resolution.noise-lines */
const NOISE_LINES: readonly string[] = ["Done in 1s", "not json", ""];

/** @hime5 msch.test.override-resolution.override-entry */
interface OverrideEntry {
  readonly key: string;
  readonly value: string;
}

const observedAt = (observations: readonly Observation[], checkpoint: string): unknown => {
  for (const entry of observations) {
    if (entry.checkpoint === checkpoint) {
      return entry.value;
    }
  }
  return { missingCheckpoint: checkpoint };
};

const checkExpected = (
  observations: readonly Observation[],
  expected: Readonly<Record<string, unknown>>,
): Verdict => {
  for (const [checkpoint, value] of Rec.toEntries(expected)) {
    const verdict = differs(checkpoint, checkpoint, observedAt(observations, checkpoint), value);
    if (Predicate.isNotUndefined(verdict)) {
      return verdict;
    }
  }
  return pass;
};

const dedupeEntries = (entries: readonly OverrideEntry[]): readonly OverrideEntry[] =>
  Arr.dedupeWith(entries, (left, right) => left.key === right.key);

const targetKeyOf = (unique: readonly OverrideEntry[], removeIndex: number): string =>
  pipe(
    Arr.get(unique, removeIndex % unique.length),
    Option.map((entry) => entry.key),
    Option.getOrElse(() => ""),
  );

const entriesRecord = (entries: readonly OverrideEntry[]): Readonly<Record<string, string>> =>
  pipe(
    entries,
    Arr.map((entry): readonly [string, string] => [entry.key, entry.value]),
    Rec.fromEntries,
  );

const manifestOf = (entries: readonly OverrideEntry[]): string => {
  const rows = pipe(
    entries,
    Arr.map((entry) => `  "${entry.key}": "${entry.value}"`),
    Arr.join("\n"),
  );
  return `packages:\n  - apps/*\ncatalog:\n${rows}\noverrides:\n${rows}\n`;
};

const formatPeerLog = (
  project: string,
  peer: string,
  parents: readonly (typeof PARENTS)[number][],
): string => {
  const encoded = pipe(
    parents,
    Arr.map((item) => `{"name":"${item.name}","version":"${item.version}"}`),
    Arr.join(","),
  );
  return `{"name":"pnpm:peer-dependency-issues","issuesByProjects":{"${project}":{"bad":{"${peer}":[{"parents":[${encoded}],"wantedRange":"^5","foundVersion":"7.1.0"}]},"missing":{},"conflicts":[]}}}`;
};

const formatAuditJson = (
  advisories: readonly { readonly moduleName: string; readonly advisoryId: string }[],
): string => {
  const encoded = pipe(
    advisories,
    Arr.map(
      (item, index) =>
        `"${String(index)}":{"module_name":"${item.moduleName}","github_advisory_id":"${item.advisoryId}"}`,
    ),
    Arr.join(","),
  );
  return `{"advisories":{${encoded}}}`;
};

/** @hime5 msch.test.override-resolution.entry-arb */
const entryArb = record({
  key: constantFrom(...OVERRIDE_NAMES),
  value: constantFrom(...OVERRIDE_VALUES),
});

oracleProperty({
  id: "msch.check-overrides.override-map-operations",
  owns: [
    "src/check-overrides/override-resolution.ts#overrideKeysOf",
    "src/check-overrides/override-resolution.ts#withoutOverride",
    "src/check-overrides/override-resolution.ts#withBaselineProbe",
  ],
  law: {
    statement:
      "overrideKeysOf locates each override key under overrides, also when the catalog names it first, withoutOverride removes only the targeted key, and withBaselineProbe adds msch-baseline-probe.",
    authority: AUTHORITY,
    limits: "Evaluated on finite YAML workspace manifests with distinct override keys.",
  },
  histories: {
    arbitrary: record({
      entries: array(entryArb, { minLength: AT_LEAST, maxLength: MOST_ENTRIES }),
      removeIndex: constantFrom(HEAD_INDEX, AFTER_HEAD),
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => {
    const unique = dedupeEntries(plan.entries);
    const target = targetKeyOf(unique, plan.removeIndex);
    const positions = pipe(
      unique,
      Arr.map((entry, index) => ({
        key: entry.key,
        line: index + unique.length + LINES_AROUND_CATALOG,
        column: PROBE_COLUMN,
      })),
    );
    const remaining = entriesRecord(
      pipe(
        unique,
        Arr.filter((entry) => entry.key !== target),
      ),
    );
    return { positions, remaining, hasProbe: true, probePreservesCount: unique.length + STEP };
  },
  driver: (plan, observe) => {
    const unique = dedupeEntries(plan.entries);
    const target = targetKeyOf(unique, plan.removeIndex);
    const overrides = entriesRecord(unique);
    const probed = withBaselineProbe(overrides);
    observe("positions", overrideKeysOf(manifestOf(unique))(overrides));
    observe("remaining", withoutOverride(target)(overrides));
    observe("hasProbe", Rec.has(probed, "msch-baseline-probe"));
    observe("probePreservesCount", Rec.keys(probed).length);
  },
  check: (_plan, observations, expected) => checkExpected(observations, expected),
});

/** @hime5 msch.test.override-resolution.scenario-arb */
const scenarioArb = oneof(
  record({ kind: constant("unused"), key: constantFrom(...OVERRIDE_NAMES) }),
  record({
    kind: constant("advisory"),
    key: constantFrom(...OVERRIDE_NAMES),
    moduleName: constantFrom(...ADVISORY_MODULES),
    advisoryId: constantFrom(...ADVISORY_IDS),
  }),
  record({ kind: constant("growth"), key: constantFrom(...OVERRIDE_NAMES) }),
  record({ kind: constant("peer-context"), key: constantFrom(...OVERRIDE_NAMES) }),
  record({ kind: constant("split"), key: constantFrom(...OVERRIDE_NAMES) }),
  record({ kind: constant("relink"), key: constantFrom(...OVERRIDE_NAMES) }),
);

/** @hime5 msch.test.override-resolution.no-findings */
const NO_FINDINGS = { peerIssues: EMPTY_STRINGS, advisories: EMPTY_STRINGS };
/** @hime5 msch.test.override-resolution.locked-node */
interface LockedNode {
  readonly id: string;
  readonly dependencies: readonly string[];
}

const node = (id: string, dependencies: readonly string[] = EMPTY_STRINGS): LockedNode => ({
  id,
  dependencies,
});

/** @hime5 msch.test.override-resolution.base-graph */
const BASE_GRAPH: readonly LockedNode[] = [
  node("package.json", ["zod@4.6.7"]),
  node("@img/sharp-linux-x64@0.35.5"),
  node("zod@4.6.7"),
  node("zod@3.25.0"),
  node("tar@7.0.0"),
  node("tar@7.1.0"),
  node("eden@1.0.0", ["tar@7.0.0", "zod@4.6.7"]),
  node("elysia@1.0.0", ["tar@7.1.0", "zod@3.25.0"]),
];

const replaced =
  (id: string, by: LockedNode) =>
  (graph: readonly LockedNode[]): readonly LockedNode[] =>
    pipe(
      graph,
      Arr.map((entry) => {
        if (entry.id === id) {
          return by;
        }
        return entry;
      }),
    );

/** @hime5 msch.test.override-resolution.candidate-graphs */
const CANDIDATE_GRAPHS: Readonly<Record<string, readonly LockedNode[]>> = {
  unused: BASE_GRAPH,
  advisory: pipe(
    BASE_GRAPH,
    replaced("@img/sharp-linux-x64@0.35.5", node("@img/sharp-linux-x64@0.35.2")),
  ),
  growth: [...BASE_GRAPH, node("zod@3.24.0")],
  "peer-context": pipe(BASE_GRAPH, replaced("zod@4.6.7", node("zod@4.6.7(typescript@7.1.0)"))),
  split: pipe(BASE_GRAPH, replaced("eden@1.0.0", node("eden@1.0.0", ["tar@7.0.0", "zod@3.25.0"]))),
  relink: pipe(BASE_GRAPH, replaced("eden@1.0.0", node("eden@1.0.0", ["tar@7.1.0", "zod@4.6.7"]))),
};

const candidateFor = (plan: {
  readonly kind: string;
  readonly moduleName?: string;
  readonly advisoryId?: string;
}): ReturnType<ReturnType<typeof resolutionOf>> => {
  const graph = CANDIDATE_GRAPHS[plan.kind] ?? BASE_GRAPH;
  if (plan.kind === "advisory") {
    const audit = formatAuditJson([
      { moduleName: plan.moduleName ?? "sharp", advisoryId: plan.advisoryId ?? "GHSA-1" },
    ]);
    const advisories = Option.getOrElse(advisoriesIn(audit), () => EMPTY_STRINGS);
    return resolutionOf({ peerIssues: EMPTY_STRINGS, advisories })(graph);
  }
  return resolutionOf(NO_FINDINGS)(graph);
};

/** @hime5 msch.test.override-resolution.judge-outcome */
interface JudgeOutcome {
  readonly verdict: string;
  readonly peerContextsChanged: boolean;
  readonly changeCount: number;
  readonly splits?: readonly string[];
}

const judgeOutcome = (outcome: JudgeOutcome): Readonly<Record<string, unknown>> => ({
  splits: EMPTY_STRINGS,
  advisories: EMPTY_STRINGS,
  ...outcome,
});

/** @hime5 msch.test.override-resolution.judge-outcomes */
const JUDGE_OUTCOMES: Readonly<Record<string, Readonly<Record<string, unknown>>>> = {
  unused: judgeOutcome({ verdict: "unused", peerContextsChanged: false, changeCount: UNCHANGED }),
  advisory: judgeOutcome({ verdict: "keep", peerContextsChanged: true, changeCount: CHANGED_ONCE }),
  growth: judgeOutcome({ verdict: "keep", peerContextsChanged: true, changeCount: CHANGED_ONCE }),
  "peer-context": judgeOutcome({
    verdict: "verify",
    peerContextsChanged: true,
    changeCount: UNCHANGED,
  }),
  split: judgeOutcome({
    verdict: "keep",
    peerContextsChanged: false,
    changeCount: UNCHANGED,
    splits: ["eden@1.0.0 -> zod@3.25.0"],
  }),
  relink: judgeOutcome({ verdict: "verify", peerContextsChanged: false, changeCount: UNCHANGED }),
};

oracleProperty({
  id: "msch.check-overrides.judge-verdicts",
  owns: [
    "src/check-overrides/override-resolution.ts#resolutionOf",
    "src/check-overrides/override-resolution.ts#judge",
  ],
  law: {
    statement:
      "judge classifies an override as unused when no version, peer context or dependency link changes, keep when removal introduces a new advisory, installs more versions or makes a package link a version of a package that the workspaces link at another version, and verify when only peer contexts or other links change.",
    authority: AUTHORITY,
    limits: "Evaluated across representative lockfile diff scenarios.",
  },
  histories: { arbitrary: scenarioArb, runs: RUNS, fixedSeeds: FIXED_SEEDS },
  model: (plan) => {
    const expected = JUDGE_OUTCOMES[plan.kind] ?? {};
    if (plan.kind === "advisory") {
      return { ...expected, advisories: [`${plan.moduleName} ${plan.advisoryId}`] };
    }
    return expected;
  },
  driver: (plan, observe) => {
    const report = judge(resolutionOf(NO_FINDINGS)(BASE_GRAPH))(plan.key, candidateFor(plan));
    observe("verdict", report.verdict);
    observe("peerContextsChanged", report.peerContextsChanged);
    observe("changeCount", report.changes.length);
    observe("splits", [...report.splits]);
    observe("advisories", [...report.advisories]);
  },
  check: (_plan, observations, expected) => checkExpected(observations, expected),
});

/** @hime5 msch.test.override-resolution.parent-arb */
const parentArb = constantFrom(...PARENTS);

/** @hime5 msch.test.override-resolution.advisory-arb */
const advisoryArb = record({
  moduleName: constantFrom(...ADVISORY_MODULES),
  advisoryId: constantFrom(...ADVISORY_IDS),
});

oracleProperty({
  id: "msch.check-overrides.peer-issues-and-advisories",
  owns: [
    "src/check-overrides/override-resolution.ts#peerIssuesIn",
    "src/check-overrides/override-resolution.ts#advisoriesIn",
  ],
  law: {
    statement:
      "peerIssuesIn attributes each unmet peer to the last package in the parent chain and ignores non-JSON lines; advisoriesIn extracts sorted module+GHSA pairs from audit JSON, and tells an output that is no audit report, such as the error of a registry that did not answer, from a report without advisories.",
    authority: AUTHORITY,
    limits: "Evaluated on generated pnpm peer-issue NDJSON logs and pnpm audit JSON payloads.",
  },
  histories: {
    arbitrary: record({
      project: constantFrom(...PROJECTS),
      peer: constantFrom(...PEERS),
      parents: array(parentArb, { minLength: AT_LEAST, maxLength: MOST_ENTRIES }),
      noise: constantFrom(...NOISE_LINES),
      validAudit: boolean(),
      advisories: array(advisoryArb, { minLength: LOWEST, maxLength: MOST_ENTRIES }),
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => {
    const dependent = Option.match(Arr.last(plan.parents), {
      onNone: () => plan.project,
      onSome: (leaf) => `${leaf.name}@${leaf.version}`,
    });
    const peer = [`${plan.project}: unmet peer ${plan.peer}@^5 of ${dependent}, found 7.1.0`];
    const labels = pipe(
      plan.advisories,
      Arr.map((item) => `${item.moduleName} ${item.advisoryId}`),
    );
    let advisories = NO_REPORT;
    if (plan.validAudit) {
      advisories = Arr.sort(Arr.dedupe(labels), Order.String);
    }
    return { peerViaPath: peer, peerDirect: peer, advisories };
  },
  driver: (plan, observe) => {
    const directParents = Option.toArray(Arr.last(plan.parents));
    const viaLog = `${formatPeerLog(plan.project, plan.peer, plan.parents)}\n${plan.noise}\n`;
    const directLog = formatPeerLog(plan.project, plan.peer, directParents);
    let auditInput = plan.noise;
    if (plan.validAudit) {
      auditInput = formatAuditJson(plan.advisories);
    }
    observe("peerViaPath", [...peerIssuesIn(viaLog)]);
    observe("peerDirect", [...peerIssuesIn(directLog)]);
    observe("advisories", [...Option.getOrElse(advisoriesIn(auditInput), () => NO_REPORT)]);
  },
  check: (_plan, observations, expected) => checkExpected(observations, expected),
});
