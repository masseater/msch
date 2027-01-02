import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as Arr, Boolean as Bool, Option, Record as Rec, pipe } from "effect";
import { boolean, constantFrom, record } from "fast-check";

import type { VersionedPackageJson } from "#/publish-workspace/manifest.ts";

import { compatCasesOf, consumerOf, smokeTargetsOf, viteOfVitePlus } from "./compat-manifest.ts";
import type { CompatCase } from "./compat-manifest.ts";
import { standaloneTarballsFor, tarballsFor } from "./compat-workspace.ts";
import type { LocalPackage } from "./compat-workspace.ts";

/** @hime5 msch.test.compat.runs */
const RUNS = 100;

/** @hime5 msch.test.compat.replay-seed */
const REPLAY_SEED = 1;

/** @hime5 msch.test.compat.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [REPLAY_SEED];

/** @hime5 msch.test.compat.authority */
const AUTHORITY = "libs/msch/AGENTS.md";

/** @hime5 msch.test.compat.node-spec */
interface NodeSpec {
  readonly range: string;
  readonly floor: string;
  readonly latest: string;
}

/** @hime5 msch.test.compat.node-specs */
const NODE_SPECS: readonly NodeSpec[] = [
  { range: "", floor: "", latest: "" },
  { range: ">=26.0.0", floor: "~26.0.0", latest: "^26" },
  { range: ">=26", floor: "~26.0.0", latest: "^26" },
  { range: ">=24.2.0", floor: "~24.2.0", latest: "^24" },
];

/** @hime5 msch.test.compat.vite-alias-kind */
type ViteAliasKind = "with-vite" | "without-vite" | "no-deps" | "invalid";

/** @hime5 msch.test.compat.bin-mode */
type BinMode = "none" | "string" | "record";

/** @hime5 msch.test.compat.peer-range-kind */
type PeerRangeKind = "outside" | "inside" | "workspace" | "absent";

/** @hime5 msch.test.compat.vite-mode */
type ViteMode = "none" | "star" | "caret";

/** @hime5 msch.test.compat.peer-mode */
type PeerMode = "declared" | "floor" | "latest";

/** @hime5 msch.test.compat.cases-plan */
interface CasesPlan {
  readonly node: NodeSpec;
  readonly hasEffect: boolean;
  readonly hasVitePlus: boolean;
  readonly viteMode: ViteMode;
  readonly hasOdd: boolean;
  readonly hasBin: boolean;
}

/** @hime5 msch.test.compat.smoke-plan */
interface SmokePlan {
  readonly usePublishConfig: boolean;
  readonly includeVite: boolean;
  readonly viteTypesOnly: boolean;
  readonly includeCss: boolean;
  readonly includePattern: boolean;
  readonly includePkgJson: boolean;
  readonly binMode: BinMode;
}

/** @hime5 msch.test.compat.local-packages */
const LOCAL_PACKAGES: readonly LocalPackage[] = [
  { name: "@scope/pkg", version: "1.0.0", tarballs: { "@scope/pkg": "pkg.tgz" }, required: true },
  {
    name: "@scope/peer",
    version: "0.20.2",
    tarballs: { "@scope/peer": "peer.tgz", "@scope/peer-linux-x64-gnu": "peer-native.tgz" },
    required: true,
  },
];

/** @hime5 msch.test.compat.standalone-local-packages */
const STANDALONE_LOCAL_PACKAGES: readonly LocalPackage[] = [
  ...LOCAL_PACKAGES,
  {
    name: "@scope/optional",
    version: "0.5.0",
    tarballs: { "@scope/optional": "optional.tgz" },
    required: false,
  },
];

/** @hime5 msch.test.compat.consumer-plan-arb */
const consumerPlanArb = record({
  label: constantFrom<CompatCase["label"]>("floor", "latest", "npx"),
  hasSibling: boolean(),
});

/** @hime5 msch.test.compat.expected-bins-by-mode */
const BINS_BY_MODE: Readonly<Record<BinMode, readonly string[]>> = {
  none: [],
  string: ["./dist/cli.mjs"],
  record: ["./dist/tool.mjs", "./dist/other.mjs"],
};

/** @hime5 msch.test.compat.bin-field-by-mode */
const BIN_FIELD_BY_MODE: Readonly<Record<BinMode, Pick<VersionedPackageJson, "bin">>> = {
  none: {},
  string: { bin: "./dist/cli.mjs" },
  record: { bin: { tool: "./dist/tool.mjs", other: "./dist/other.mjs" } },
};

/** @hime5 msch.test.compat.peer-map-by-kind */
const PEER_MAP_BY_KIND: Readonly<Record<PeerRangeKind, Readonly<Record<string, string>>>> = {
  outside: { "@scope/peer": "~0.16.0" },
  inside: { "@scope/peer": ">=0.16.0" },
  workspace: { "@scope/peer": "workspace:^" },
  absent: {},
};

const observedAt = (observations: readonly Observation[], checkpoint: string): unknown => {
  for (const entry of observations) {
    if (entry.checkpoint === checkpoint) {
      return entry.value;
    }
  }
  return { missingCheckpoint: checkpoint };
};

const checkField = (
  observations: readonly Observation[],
  checkpoint: string,
  expected: unknown,
): Verdict =>
  differs(checkpoint, checkpoint, observedAt(observations, checkpoint), expected) ?? pass;

/** @hime5 msch.test.compat.cases-plan-arb */
const casesPlanArb = record({
  node: constantFrom(...NODE_SPECS),
  hasEffect: boolean(),
  hasVitePlus: boolean(),
  viteMode: constantFrom<ViteMode>("none", "star", "caret"),
  hasOdd: boolean(),
  hasBin: boolean(),
});

/** @hime5 msch.test.compat.alias-plan-arb */
const aliasPlanArb = record({
  kind: constantFrom<ViteAliasKind>("with-vite", "without-vite", "no-deps", "invalid"),
  spec: constantFrom("npm:@voidzero-dev/vite-plus-core@8.3.8001", "^8.0.0"),
});

/** @hime5 msch.test.compat.smoke-plan-arb */
const smokePlanArb = record({
  usePublishConfig: boolean(),
  includeVite: boolean(),
  viteTypesOnly: boolean(),
  includeCss: boolean(),
  includePattern: boolean(),
  includePkgJson: boolean(),
  binMode: constantFrom<BinMode>("none", "string", "record"),
});

/** @hime5 msch.test.compat.tarballs-plan-arb */
const tarballsPlanArb = record({
  peerRange: constantFrom<PeerRangeKind>("outside", "inside", "workspace", "absent"),
});

const maybeEntry = <Value>(
  enabled: boolean,
  entry: readonly [string, Value],
): readonly (readonly [string, Value])[] => {
  if (enabled) {
    return [entry];
  }
  return [];
};

/** @hime5 msch.test.compat.peer-prefix */
const PEER_PREFIX: Readonly<Record<PeerMode, string>> = {
  declared: "^",
  floor: "~",
  latest: "^",
};

const peersFor = (plan: CasesPlan, mode: PeerMode): Readonly<Record<string, string>> => {
  const prefix = PEER_PREFIX[mode];
  const allowVite = mode === "declared" || !plan.hasVitePlus;
  return Rec.fromEntries([
    ...maybeEntry(plan.hasEffect, ["effect", `${prefix}4.1.2`]),
    ...maybeEntry(plan.hasVitePlus, ["vite-plus", `${prefix}1.8.0`]),
    ...maybeEntry(allowVite && plan.viteMode === "caret", ["vite", `${prefix}8.0.0`]),
    ...maybeEntry(allowVite && plan.viteMode === "star", ["vite", "*"]),
    ...maybeEntry(mode !== "floor" && plan.hasOdd, ["odd", "workspace:^"]),
  ]);
};

/** @hime5 msch.test.compat.static-alias-texts */
const STATIC_ALIAS_TEXTS: Readonly<Record<ViteAliasKind, string>> = {
  "with-vite": "",
  "without-vite": '{"dependencies":{"oxlint":"=1.94.0"}}',
  "no-deps": '{"name":"vite-plus"}',
  invalid: "not json",
};

const smokeManifestOf = (plan: SmokePlan): VersionedPackageJson => {
  const viteTarget = Bool.match(plan.viteTypesOnly, {
    onTrue: (): unknown => ({ types: "./dist/vite.d.mts" }),
    onFalse: (): unknown => "./dist/vite.mjs",
  });
  const exportsMap = Rec.fromEntries([
    [".", { types: "./dist/index.d.mts", default: "./dist/index.mjs" }],
    ...maybeEntry(plan.includeVite, ["./vite", viteTarget]),
    ...maybeEntry(plan.includeCss, ["./style.css", "./src/app/style.css"]),
    ...maybeEntry(plan.includePattern, ["./presets/*", "./presets/*"]),
    ...maybeEntry(plan.includePkgJson, ["./package.json", "./package.json"]),
  ]);
  const binField = BIN_FIELD_BY_MODE[plan.binMode];
  if (!plan.usePublishConfig) {
    return { name: "@scope/pkg", version: "1.0.0", exports: exportsMap, ...binField };
  }
  const fallbackBin = Bool.match(plan.binMode === "none", {
    onTrue: (): Pick<VersionedPackageJson, "bin"> => ({}),
    onFalse: (): Pick<VersionedPackageJson, "bin"> => ({ bin: { old: "./bin/old.ts" } }),
  });
  return {
    name: "@scope/pkg",
    version: "1.0.0",
    exports: { ".": "./src/a.ts" },
    ...fallbackBin,
    publishConfig: { exports: exportsMap, ...binField },
  };
};

oracleProperty({
  id: "msch.publish-workspace.compat-cases-of",
  owns: ["src/publish-workspace/check-compat/compat-manifest.ts#compatCasesOf"],
  law: {
    statement:
      "compatCasesOf returns empty when engines.node is absent, otherwise emits floor and latest cases, and an npx case only when the package has a bin to run, where floor pins valid peer minima with ~, omits unparseable peer ranges, and drops vite when vite-plus is also a peer.",
    authority: AUTHORITY,
    limits:
      "Evaluated on generated Node ranges, with and without a bin, and combinations of effect, vite-plus, vite, and workspace:^ peers.",
  },
  histories: { arbitrary: casesPlanArb, runs: RUNS, fixedSeeds: FIXED_SEEDS },
  model: (plan) => {
    if (plan.node.range === "") {
      return { cases: [] };
    }
    const installed = [
      { label: "floor", node: plan.node.floor, peers: peersFor(plan, "floor") },
      { label: "latest", node: plan.node.latest, peers: peersFor(plan, "latest") },
    ];
    return {
      cases: Bool.match(plan.hasBin, {
        onTrue: () => [...installed, { label: "npx", node: plan.node.latest, peers: {} }],
        onFalse: () => installed,
      }),
    };
  },
  driver: (plan, observe) => {
    const enginesField = Bool.match(plan.node.range === "", {
      onTrue: (): Pick<VersionedPackageJson, "engines"> => ({}),
      onFalse: (): Pick<VersionedPackageJson, "engines"> => ({
        engines: { node: plan.node.range },
      }),
    });
    const cases = compatCasesOf({
      name: "@scope/pkg",
      version: "1.0.0",
      ...enginesField,
      ...Bool.match(plan.hasBin, {
        onTrue: (): Pick<VersionedPackageJson, "bin"> => ({ bin: { tool: "./bin/tool.ts" } }),
        onFalse: (): Pick<VersionedPackageJson, "bin"> => ({}),
      }),
      peerDependencies: peersFor(plan, "declared"),
    });
    observe(
      "cases",
      pipe(
        cases,
        Arr.map((entry) => ({ label: entry.label, node: entry.node, peers: { ...entry.peers } })),
      ),
    );
  },
  check: (_plan, observations, expected) => checkField(observations, "cases", expected.cases),
});

oracleProperty({
  id: "msch.publish-workspace.vite-of-vite-plus",
  owns: ["src/publish-workspace/check-compat/compat-manifest.ts#viteOfVitePlus"],
  law: {
    statement:
      "viteOfVitePlus is the version of vite that the package.json of vite-plus depends on, and none when dependencies, vite, or valid JSON is absent.",
    authority: AUTHORITY,
    limits:
      "Evaluated on valid manifests with or without vite dependency and invalid JSON strings.",
  },
  histories: { arbitrary: aliasPlanArb, runs: RUNS, fixedSeeds: FIXED_SEEDS },
  model: (plan) => ({
    vite: Bool.match(plan.kind === "with-vite", {
      onTrue: () => plan.spec,
      onFalse: () => "none",
    }),
  }),
  driver: (plan, observe) => {
    const text = Bool.match(plan.kind === "with-vite", {
      onTrue: () => `{"dependencies":{"vite":"${plan.spec}","oxlint":"=1.94.0"}}`,
      onFalse: () => STATIC_ALIAS_TEXTS[plan.kind],
    });
    observe(
      "vite",
      pipe(
        viteOfVitePlus(text),
        Option.getOrElse(() => "none"),
      ),
    );
  },
  check: (_plan, observations, expected) => checkField(observations, "vite", expected.vite),
});

oracleProperty({
  id: "msch.publish-workspace.smoke-targets-of",
  owns: ["src/publish-workspace/check-compat/compat-manifest.ts#smokeTargetsOf"],
  law: {
    statement:
      "smokeTargetsOf prefers publishConfig over top-level exports/bin, imports only non-pattern runtime module subpaths (excluding package.json, types-only, and stylesheets), and collects all bin targets.",
    authority: AUTHORITY,
    limits:
      "Evaluated on generated manifests combining publishConfig fallback, types-only, CSS, pattern, and bin shapes.",
  },
  histories: { arbitrary: smokePlanArb, runs: RUNS, fixedSeeds: FIXED_SEEDS },
  model: (plan) => {
    const imports = ["@scope/pkg"];
    if (plan.includeVite && !plan.viteTypesOnly) {
      imports.push("@scope/pkg/vite");
    }
    return { imports, bins: [...BINS_BY_MODE[plan.binMode]] };
  },
  driver: (plan, observe) => {
    const targets = smokeTargetsOf(smokeManifestOf(plan));
    observe("targets", { imports: [...targets.imports], bins: [...targets.bins] });
  },
  check: (_plan, observations, expected) => checkField(observations, "targets", expected),
});

oracleProperty({
  id: "msch.publish-workspace.tarballs-for",
  owns: ["src/publish-workspace/check-compat/compat-workspace.ts#tarballsFor"],
  law: {
    statement:
      "tarballsFor includes a local sibling's tarballs (and its native tarballs) when no peer range constrains it, when its version satisfies the peer range, or when the peer range is not a valid semver range (such as workspace:^), and excludes it otherwise.",
    authority: AUTHORITY,
    limits:
      "Evaluated on a local package pair with sibling version 0.20.2 against matching, non-matching, workspace-protocol, and absent peer ranges.",
  },
  histories: { arbitrary: tarballsPlanArb, runs: RUNS, fixedSeeds: FIXED_SEEDS },
  model: (plan) => {
    if (plan.peerRange === "outside") {
      return { tarballs: { "@scope/pkg": "pkg.tgz" } };
    }
    return {
      tarballs: {
        "@scope/pkg": "pkg.tgz",
        "@scope/peer": "peer.tgz",
        "@scope/peer-linux-x64-gnu": "peer-native.tgz",
      },
    };
  },
  driver: (plan, observe) => {
    observe("tarballs", { ...tarballsFor(PEER_MAP_BY_KIND[plan.peerRange])(LOCAL_PACKAGES) });
  },
  check: (_plan, observations, expected) => checkField(observations, "tarballs", expected.tarballs),
});

oracleProperty({
  id: "msch.publish-workspace.standalone-tarballs-for",
  owns: ["src/publish-workspace/check-compat/compat-workspace.ts#standaloneTarballsFor"],
  law: {
    statement:
      "standaloneTarballsFor excludes optional local siblings (required: false) and includes required local siblings only when they satisfy the declared peer range.",
    authority: AUTHORITY,
    limits:
      "Evaluated on a local package set containing the package, one required sibling (0.20.2), and one optional sibling against matching, non-matching, workspace-protocol, and absent ranges.",
  },
  histories: { arbitrary: tarballsPlanArb, runs: RUNS, fixedSeeds: FIXED_SEEDS },
  model: (plan) => {
    if (plan.peerRange === "outside") {
      return { tarballs: { "@scope/pkg": "pkg.tgz" } };
    }
    return {
      tarballs: {
        "@scope/pkg": "pkg.tgz",
        "@scope/peer": "peer.tgz",
        "@scope/peer-linux-x64-gnu": "peer-native.tgz",
      },
    };
  },
  driver: (plan, observe) => {
    observe("tarballs", {
      ...standaloneTarballsFor(PEER_MAP_BY_KIND[plan.peerRange])(STANDALONE_LOCAL_PACKAGES),
    });
  },
  check: (_plan, observations, expected) => checkField(observations, "tarballs", expected.tarballs),
});

oracleProperty({
  id: "msch.publish-workspace.consumer-of",
  owns: ["src/publish-workspace/check-compat/compat-manifest.ts#consumerOf"],
  law: {
    statement:
      "The consumer of a case depends on Node.js in the range of the case. With npx it depends on the package under test only, and the local siblings that this package requires come from their tarballs through overrides. Otherwise it also depends on the peers and on every local tarball, and overrides hold each of them at that version for the packages below it, so that the peer ranges upstream packages declare against each other cannot bring a second copy.",
    authority: AUTHORITY,
    limits:
      "Evaluated across floor, latest, and npx modes with and without a local sibling tarball.",
  },
  histories: { arbitrary: consumerPlanArb, runs: RUNS, fixedSeeds: FIXED_SEEDS },
  model: ({ label, hasSibling }) => {
    const sibling = Rec.fromEntries(maybeEntry(hasSibling, ["@scope/peer", "file:peer.tgz"]));
    const own = { "@scope/pkg": "file:pkg.tgz" };
    const runtime = { node: "runtime:~26.0.0" };
    if (label === "npx") {
      return { consumer: { dependencies: { ...own, ...runtime }, overrides: sibling } };
    }
    const installed = { effect: "^4.1.0", ...own, ...sibling };
    return { consumer: { dependencies: { ...installed, ...runtime }, overrides: installed } };
  },
  driver: ({ label, hasSibling }, observe) => {
    const { dependencies, overrides } = consumerOf({
      name: "@scope/pkg",
      label,
      node: "~26.0.0",
      peers: Rec.fromEntries(maybeEntry(label !== "npx", ["effect", "^4.1.0"])),
      tarballs: Rec.fromEntries([
        ["@scope/pkg", "pkg.tgz"],
        ...maybeEntry(hasSibling, ["@scope/peer", "peer.tgz"]),
      ]),
    });
    observe("consumer", { dependencies: { ...dependencies }, overrides: { ...overrides } });
  },
  check: (_plan, observations, expected) => checkField(observations, "consumer", expected.consumer),
});
