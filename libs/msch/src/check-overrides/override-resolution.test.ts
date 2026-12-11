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
/** @hime5 msch.test.override-resolution.zero */
const ZERO = 0;
/** @hime5 msch.test.override-resolution.one */
const ONE = 1;
/** @hime5 msch.test.override-resolution.three */
const THREE = 3;
/** @hime5 msch.test.override-resolution.four */
const FOUR = 4;
/** @hime5 msch.test.override-resolution.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [ONE];
/** @hime5 msch.test.override-resolution.authority */
const AUTHORITY = "libs/msch/src/check-overrides/override-resolution.ts and repository#2281";
/** @hime5 msch.test.override-resolution.empty-strings */
const EMPTY_STRINGS: readonly string[] = [];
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
  return `packages:\n  - apps/*\noverrides:\n${rows}\n`;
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
      "overrideKeysOf locates each override key in YAML, withoutOverride removes only the targeted key, and withBaselineProbe adds msch-baseline-probe.",
    authority: AUTHORITY,
    limits: "Evaluated on finite YAML workspace manifests with distinct override keys.",
  },
  histories: {
    arbitrary: record({
      entries: array(entryArb, { minLength: ONE, maxLength: THREE }),
      removeIndex: constantFrom(ZERO, ONE),
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => {
    const unique = dedupeEntries(plan.entries);
    const target = targetKeyOf(unique, plan.removeIndex);
    const positions = pipe(
      unique,
      Arr.map((entry, index) => ({ key: entry.key, line: index + FOUR, column: THREE })),
    );
    const remaining = entriesRecord(
      pipe(
        unique,
        Arr.filter((entry) => entry.key !== target),
      ),
    );
    return { positions, remaining, hasProbe: true, probePreservesCount: unique.length + ONE };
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
);

/** @hime5 msch.test.override-resolution.no-findings */
const NO_FINDINGS = { peerIssues: EMPTY_STRINGS, advisories: EMPTY_STRINGS };
/** @hime5 msch.test.override-resolution.base-lockfile */
const BASE_LOCKFILE: readonly string[] = ["@img/sharp-linux-x64@0.35.5", "zod@4.6.7"];

const candidateFor = (plan: {
  readonly kind: "unused" | "advisory" | "growth" | "peer-context";
  readonly moduleName?: string;
  readonly advisoryId?: string;
}): ReturnType<ReturnType<typeof resolutionOf>> => {
  if (plan.kind === "advisory") {
    const audit = formatAuditJson([
      { moduleName: plan.moduleName ?? "sharp", advisoryId: plan.advisoryId ?? "GHSA-1" },
    ]);
    return resolutionOf({ peerIssues: EMPTY_STRINGS, advisories: advisoriesIn(audit) })([
      "@img/sharp-linux-x64@0.35.2",
      "zod@4.6.7",
    ]);
  }
  if (plan.kind === "growth") {
    return resolutionOf(NO_FINDINGS)([...BASE_LOCKFILE, "zod@3.25.0"]);
  }
  if (plan.kind === "peer-context") {
    return resolutionOf(NO_FINDINGS)([
      "@img/sharp-linux-x64@0.35.5",
      "zod@4.6.7(typescript@7.1.0)",
    ]);
  }
  return resolutionOf(NO_FINDINGS)(BASE_LOCKFILE);
};

const judgeOutcome = (
  verdict: string,
  peerContextsChanged: boolean,
  changeCount: number,
): Readonly<Record<string, unknown>> => ({
  verdict,
  peerContextsChanged,
  changeCount,
  advisories: EMPTY_STRINGS,
});

oracleProperty({
  id: "msch.check-overrides.judge-verdicts",
  owns: [
    "src/check-overrides/override-resolution.ts#resolutionOf",
    "src/check-overrides/override-resolution.ts#judge",
  ],
  law: {
    statement:
      "judge classifies an override as unused when nothing changes, keep when removal introduces a new advisory or installs more versions, and verify when only peer contexts change.",
    authority: AUTHORITY,
    limits: "Evaluated across representative lockfile diff scenarios.",
  },
  histories: { arbitrary: scenarioArb, runs: RUNS, fixedSeeds: FIXED_SEEDS },
  model: (plan) => {
    if (plan.kind === "unused") {
      return judgeOutcome("unused", false, ZERO);
    }
    if (plan.kind === "advisory") {
      return {
        ...judgeOutcome("keep", true, ONE),
        advisories: [`${plan.moduleName} ${plan.advisoryId}`],
      };
    }
    if (plan.kind === "growth") {
      return judgeOutcome("keep", true, ONE);
    }
    return judgeOutcome("verify", true, ZERO);
  },
  driver: (plan, observe) => {
    const report = judge(resolutionOf(NO_FINDINGS)(BASE_LOCKFILE))(plan.key, candidateFor(plan));
    observe("verdict", report.verdict);
    observe("peerContextsChanged", report.peerContextsChanged);
    observe("changeCount", report.changes.length);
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
      "peerIssuesIn attributes each unmet peer to the last package in the parent chain and ignores non-JSON lines; advisoriesIn extracts sorted module+GHSA pairs from audit JSON.",
    authority: AUTHORITY,
    limits: "Evaluated on generated pnpm peer-issue NDJSON logs and pnpm audit JSON payloads.",
  },
  histories: {
    arbitrary: record({
      project: constantFrom(...PROJECTS),
      peer: constantFrom(...PEERS),
      parents: array(parentArb, { minLength: ONE, maxLength: THREE }),
      noise: constantFrom(...NOISE_LINES),
      validAudit: boolean(),
      advisories: array(advisoryArb, { minLength: ZERO, maxLength: THREE }),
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
    let advisories = EMPTY_STRINGS;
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
    observe("advisories", [...advisoriesIn(auditInput)]);
  },
  check: (_plan, observations, expected) => checkExpected(observations, expected),
});
