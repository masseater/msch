import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as Arr, Boolean as Bool, Option, Record as Rec, String as Str, pipe } from "effect";
import { array, boolean, constantFrom, record, subarray } from "fast-check";

import { withCrateVersion, withLockedVersion } from "#/publish-workspace/crate-versions.ts";
import { entriesIn, shippedMessages } from "#/publish-workspace/find-changes/index.ts";
import { withVersion } from "#/publish-workspace/json-field.ts";

import { describeRaises } from "./explain-raises.ts";
import { followingRaises } from "./following-raises.ts";

/** @hime5 msch.test.propose.runs */
const RUNS = 100;

/** @hime5 msch.test.propose.lowest */
const LOWEST = 0;

/** @hime5 msch.test.propose.replay-seed */
const REPLAY_SEED = 1;

/** @hime5 msch.test.propose.at-least */
const AT_LEAST = 1;

/** @hime5 msch.test.propose.max-commits */
const MAX_COMMITS = 5;

/** @hime5 msch.test.propose.max-files */
const MAX_FILES = 3;

/** @hime5 msch.test.propose.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [REPLAY_SEED];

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
  files: array(fileCaseArb, { minLength: AT_LEAST, maxLength: MAX_FILES }),
});

/** @hime5 msch.test.propose.shipped-plan-arb */
const shippedPlanArb = record({
  commits: array(commitArb, { minLength: LOWEST, maxLength: MAX_COMMITS }),
});

/** @hime5 msch.test.propose.rewrite-plan-arb */
const rewritePlanArb = record({
  name: constantFrom("a", "tool", "y8"),
  from: constantFrom("0.1.0", "1.2.3"),
  to: constantFrom("0.2.0", "2.0.0"),
});

const formatGitRecord = (message: string, files: readonly string[]): string =>
  `\u001E${message}\n\u001F\u0000\n${Arr.join(files, "\u0000")}\u0000`;

oracleProperty({
  id: "msch.publish-workspace.shipped-messages",
  owns: [
    "src/publish-workspace/find-changes/shipped-files.ts#shippedMessages",
    "src/publish-workspace/find-changes/change-log.ts#entriesIn",
  ],
  law: {
    statement:
      "shippedMessages keeps only commit messages that touch at least one shipped file inside the target paths.",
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
    observe("messages", [...shippedMessages(entriesIn(log), TARGET_PATHS)]);
  },
  check: (_plan, observations, expected) =>
    combineVerdicts([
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
    "src/publish-workspace/propose-release/explain-raises.ts#describeRaises",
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
          reasons: [],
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

/** @hime5 msch.test.propose.stale-version */
const STALE_VERSION = "0.4.1";

/** @hime5 msch.test.propose.outside-name */
const OUTSIDE_NAME = "@own/outside";

/** @hime5 msch.test.propose.outside-installed */
const OUTSIDE_INSTALLED = "1.3.0";

/** @hime5 msch.test.propose.outside-stale */
const OUTSIDE_STALE = "1.2.9";

/** @hime5 msch.test.propose.graph-plan */
interface GraphPlan {
  readonly requires: readonly (readonly string[])[];
  readonly direct: readonly boolean[];
  readonly released: readonly boolean[];
  readonly pinned: readonly (readonly string[])[];
  readonly stale: readonly (readonly string[])[];
  readonly outside: readonly boolean[];
  readonly outsideStale: readonly boolean[];
  readonly exact: readonly boolean[];
  readonly peers: readonly boolean[];
  readonly breaking: readonly boolean[];
}

/** @hime5 msch.test.propose.moved */
interface Moved {
  readonly pin: string;
  readonly target: string;
}

/** @hime5 msch.test.propose.minor-parts */
const MINOR_PARTS = 2;

/** @hime5 msch.test.propose.graph-names-arb */
const graphNamesArb = array(subarray([...GRAPH_NAMES]), {
  minLength: GRAPH_NAMES.length,
  maxLength: GRAPH_NAMES.length,
});

/** @hime5 msch.test.propose.graph-flags-arb */
const graphFlagsArb = array(boolean(), {
  minLength: GRAPH_NAMES.length,
  maxLength: GRAPH_NAMES.length,
});

/** @hime5 msch.test.propose.graph-plan-arb */
const graphPlanArb = record({
  requires: graphNamesArb,
  direct: graphFlagsArb,
  released: graphFlagsArb,
  pinned: graphNamesArb,
  stale: graphNamesArb,
  outside: graphFlagsArb,
  outsideStale: graphFlagsArb,
  exact: graphFlagsArb,
  peers: graphFlagsArb,
  breaking: graphFlagsArb,
});

const requiresOf = (plan: GraphPlan, index: number): readonly string[] =>
  pipe(
    plan.requires[index] ?? [],
    Arr.filter((name) => name !== GRAPH_NAMES[index]),
  );

const signOf = (plan: GraphPlan, index: number): string =>
  Bool.match(plan.exact[index] === true, { onTrue: () => "", onFalse: () => "~" });

const minorOf = (version: string): string =>
  pipe(Str.split(version, "."), Arr.take(MINOR_PARTS), Arr.join("."));

const isLeftBehind = (plan: GraphPlan, index: number, moved: Moved): boolean => {
  if (plan.exact[index] === true) {
    return moved.pin !== moved.target;
  }
  return minorOf(moved.pin) !== minorOf(moved.target);
};

const pinOf = (plan: GraphPlan, index: number, name: string): string => {
  if ((plan.stale[index] ?? []).includes(name)) {
    return STALE_VERSION;
  }
  return GRAPH_VERSION;
};

const pinsOf = (plan: GraphPlan, index: number): Readonly<Record<string, string>> =>
  pipe(
    requiresOf(plan, index),
    Arr.filter((name) => (plan.pinned[index] ?? []).includes(name)),
    Arr.map((name): readonly [string, string] => [name, pinOf(plan, index, name)]),
    Rec.fromEntries,
  );

const outsidePinsOf = (plan: GraphPlan, index: number): Readonly<Record<string, string>> => {
  if (plan.outside[index] !== true) {
    return {};
  }
  if (plan.outsideStale[index] === true) {
    return { [OUTSIDE_NAME]: OUTSIDE_STALE };
  }
  return { [OUTSIDE_NAME]: OUTSIDE_INSTALLED };
};

const writtenPinsOf = (plan: GraphPlan, index: number): Readonly<Record<string, string>> =>
  pipe(
    { ...pinsOf(plan, index), ...outsidePinsOf(plan, index) },
    Rec.map((pin) => `${signOf(plan, index)}${pin}`),
  );

/** @hime5 msch.test.propose.graph-raises */
interface GraphRaises {
  readonly direct: ReadonlyMap<string, string>;
  readonly following: ReadonlyMap<string, string>;
}

const targetOf = ({ direct, following }: GraphRaises, name: string): string =>
  direct.get(name) ?? following.get(name) ?? GRAPH_VERSION;

const isMovedPeer = (plan: GraphPlan, index: number, moved: Moved): boolean => {
  const isOtherMinor = minorOf(moved.pin) !== minorOf(moved.target);
  return (
    plan.peers[index] === true &&
    (isOtherMinor || (plan.exact[index] === true && moved.pin < moved.target))
  );
};

const hasMovedPeer = (plan: GraphPlan, raises: GraphRaises, index: number): boolean =>
  pipe(
    Rec.toEntries(pinsOf(plan, index)),
    Arr.some(([name, pin]) => isMovedPeer(plan, index, { pin, target: targetOf(raises, name) })),
  );

const isStaleIn = (plan: GraphPlan, raises: GraphRaises, index: number): boolean =>
  pipe(
    Rec.toEntries(pinsOf(plan, index)),
    Arr.some(([name, pin]) => isLeftBehind(plan, index, { pin, target: targetOf(raises, name) })),
  ) ||
  (plan.outside[index] === true && plan.outsideStale[index] === true);

const versionIn = (plan: GraphPlan, raises: GraphRaises, index: number): string => {
  const name = GRAPH_NAMES[index] ?? "";
  const held = targetOf(raises, name);
  const released = plan.released[index] === true;
  const raised = held !== GRAPH_VERSION || (released && isStaleIn(plan, raises, index));
  if (raised && released && hasMovedPeer(plan, raises, index)) {
    return DIRECT_VERSION;
  }
  if (raised && held === GRAPH_VERSION) {
    return FOLLOWING_VERSION;
  }
  return held;
};

const settledRaises = (plan: GraphPlan, raises: GraphRaises): GraphRaises => {
  const next: GraphRaises = {
    direct: new Map(
      pipe(
        GRAPH_NAMES,
        Arr.map((name, index): readonly [string, string] => [name, versionIn(plan, raises, index)]),
        Arr.filter(([name]) => raises.direct.has(name)),
      ),
    ),
    following: new Map(
      pipe(
        GRAPH_NAMES,
        Arr.map((name, index): readonly [string, string] => [name, versionIn(plan, raises, index)]),
        Arr.filter(([name, version]) => !raises.direct.has(name) && version !== GRAPH_VERSION),
      ),
    ),
  };
  const isSame = pipe(
    GRAPH_NAMES,
    Arr.every((name) => targetOf(next, name) === targetOf(raises, name)),
  );
  if (isSame) {
    return raises;
  }
  return settledRaises(plan, next);
};

const directVersionOf = (plan: GraphPlan, index: number): string =>
  Bool.match(plan.breaking[index] === true, {
    onTrue: () => DIRECT_VERSION,
    onFalse: () => FOLLOWING_VERSION,
  });

const directOf = (plan: GraphPlan): ReadonlyMap<string, string> =>
  new Map(
    pipe(
      GRAPH_NAMES,
      Arr.map((name, index): readonly [string, string] => [name, directVersionOf(plan, index)]),
      Arr.filter((_entry, index) => plan.direct[index] === true),
    ),
  );

const directRaisesOf = (plan: GraphPlan): Parameters<typeof followingRaises>[2] =>
  pipe(
    [...directOf(plan)],
    Arr.map(([name, to]) => ({
      name,
      directory: `libs/${name}`,
      from: GRAPH_VERSION,
      to,
      reasons: [],
      manifest: { path: `libs/${name}/package.json`, text: "{}" },
    })),
  );

const expectedRaises = (plan: GraphPlan): readonly string[] => {
  const { direct, following } = settledRaises(plan, {
    direct: directOf(plan),
    following: new Map(),
  });
  return Arr.sort(
    Arr.map([...direct, ...following], ([name, version]) => `${name}@${version}`),
    Str.Order,
  );
};

const manifestTextOf = (plan: GraphPlan, index: number): string => {
  const written = pipe(
    requiresOf(plan, index),
    Arr.map((name) => `"${name}": "workspace:*"`),
    Arr.join(", "),
  );
  return `{ "name": "${GRAPH_NAMES[index] ?? ""}", "version": "${GRAPH_VERSION}", "peerDependencies": { ${written} } }`;
};

const peersOf = (plan: GraphPlan, index: number): Readonly<Record<string, string>> => {
  if (plan.peers[index] !== true) {
    return {};
  }
  return Rec.map(pinsOf(plan, index), (pin) => `${signOf(plan, index)}${pin}`);
};

oracleProperty({
  id: "msch.publish-workspace.following-raises",
  owns: ["src/publish-workspace/propose-release/following-raises.ts#followingRaises"],
  law: {
    statement:
      "followingRaises keeps every direct raise and adds a raise for each package on npm whose published manifest names one of its workspace: requirements by a range that the version the release leaves that requirement at falls outside of, or names a package of its own scope from outside the repository by a range that the installed version falls outside of, repeated until no such package is left, so a later patch of a requirement raises nothing and no published package keeps shutting out the current version of its own scope, whether the requirement is raised now, was raised earlier without it, or was raised in another repository. A raised package whose workspace: peer range no longer overlaps the published one is raised by at least a minor version, and any other package it adds by a patch.",
    authority: AUTHORITY,
    limits:
      "Evaluated on every requirement graph over four packages, cycles included, with each requirement pinned fresh, pinned stale or not pinned by the published manifest, and each package pinning one package of its scope from outside the repository fresh, stale or not at all; the pins of a package are all ~ ranges, as the pack hook writes them for a library, or all exact versions, as it writes them for a plugin.",
  },
  histories: { arbitrary: graphPlanArb, runs: RUNS, fixedSeeds: FIXED_SEEDS },
  model: (plan) => ({ raises: expectedRaises(plan) }),
  driver: (plan, observe) => {
    const packages = pipe(
      GRAPH_NAMES,
      Arr.map((name, index) => ({
        file: `libs/${name}/package.json`,
        directory: `libs/${name}`,
        name,
        version: GRAPH_VERSION,
        base: GRAPH_VERSION,
        previous: Option.none(),
        out: false,
        text: manifestTextOf(plan, index),
        depends: [],
        links: [],
        installs: [],
        requires: requiresOf(plan, index),
      })),
    );
    const shipped = pipe(
      packages,
      Arr.map((pack, index) => ({
        pack,
        pins: writtenPinsOf(plan, index),
        peers: peersOf(plan, index),
        out: plan.released[index],
      })),
      Arr.filter(({ out }) => out === true),
      Arr.map(({ pack, pins, peers }) => ({
        pack,
        pins,
        peers,
        installed: { [OUTSIDE_NAME]: OUTSIDE_INSTALLED },
      })),
    );
    const raised = Arr.map(
      followingRaises(packages, shipped, directRaisesOf(plan)),
      ({ name, to }) => `${name}@${to}`,
    );
    observe("raises", Arr.sort(raised, Str.Order));
  },
  check: (_plan, observations, expected) =>
    checkField({
      observations,
      checkpoint: "raises",
      law: "followingRaises raises every package whose published pins the release leaves stale",
      expected: expected.raises,
    }),
});
