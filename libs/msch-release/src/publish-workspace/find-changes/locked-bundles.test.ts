import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as Arr, Option, pipe } from "effect";
import { array, constantFrom, record, subarray } from "fast-check";

import { reachedIn } from "./locked-bundles.ts";

/** @hime5 msch.test.locked-bundles.authority */
const AUTHORITY = "libs/msch/AGENTS.md";

/** @hime5 msch.test.locked-bundles.runs */
const RUNS = 500;

/** @hime5 msch.test.locked-bundles.replay-seed */
const REPLAY_SEED = 1;

/** @hime5 msch.test.locked-bundles.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [REPLAY_SEED];

/** @hime5 msch.test.locked-bundles.locked */
interface Locked {
  readonly name: string;
  readonly version: string;
}

/** @hime5 msch.test.locked-bundles.first-beta */
const FIRST_BETA: Locked = { name: "@scope/beta", version: "1.0.0" };

/** @hime5 msch.test.locked-bundles.second-beta */
const SECOND_BETA: Locked = { name: "@scope/beta", version: "2.0.0" };

/** @hime5 msch.test.locked-bundles.packages */
const PACKAGES: readonly Locked[] = [
  { name: "alpha", version: "1.0.0" },
  FIRST_BETA,
  SECOND_BETA,
  { name: "gamma", version: "1.0.0" },
  { name: "delta", version: "1.0.0" },
];

/** @hime5 msch.test.locked-bundles.alias */
const ALIAS = "lefty";

/** @hime5 msch.test.locked-bundles.names */
const NAMES = ["alpha", "@scope/beta", "gamma", "delta", ALIAS] as const;

/** @hime5 msch.test.locked-bundles.name-of */
type NameOf = (locked: Locked) => string;

/** @hime5 msch.test.locked-bundles.called */
const CALLED = {
  own: ({ name }) => name,
  alias: () => ALIAS,
} as const satisfies Readonly<Record<string, NameOf>>;

type Naming = keyof typeof CALLED;

/** @hime5 msch.test.locked-bundles.version-after */
type VersionAfter = (version: string) => string;

const sameVersion: VersionAfter = (version) => version;

/** @hime5 msch.test.locked-bundles.changes */
const CHANGES = {
  version: () => "9.0.0",
  patch: (version) => `${version}(patch_hash=second)`,
  peer: (version) => `${version}(react@19.0.0)`,
  dependency: sameVersion,
  direct: sameVersion,
} as const satisfies Readonly<Record<string, VersionAfter>>;

type Change = keyof typeof CHANGES;

/** @hime5 msch.test.locked-bundles.max-links */
const MAX_LINKS = 6;

/** @hime5 msch.test.locked-bundles.own-file */
const OWN_FILE = "libs/tool/package.json";

/** @hime5 msch.test.locked-bundles.other-file */
const OTHER_FILE = "libs/other/package.json";

/** @hime5 msch.test.locked-bundles.link */
interface Link {
  readonly naming: Naming;
  readonly target: Locked;
}

/** @hime5 msch.test.locked-bundles.edge */
interface Edge extends Link {
  readonly from: Locked;
}

/** @hime5 msch.test.locked-bundles.plan */
interface Plan {
  readonly edges: readonly Edge[];
  readonly depends: readonly Link[];
  readonly imported: readonly string[];
  readonly installs: readonly string[];
  readonly changed: Locked;
  readonly change: Change;
}

/** @hime5 msch.test.locked-bundles.package-arb */
const packageArb = constantFrom(...PACKAGES);

/** @hime5 msch.test.locked-bundles.link-arbs */
const LINK_ARBS = {
  naming: constantFrom<Naming>("own", "alias"),
  target: packageArb,
};

/** @hime5 msch.test.locked-bundles.plan-arb */
const planArb = record({
  edges: array(record({ ...LINK_ARBS, from: packageArb }), { maxLength: MAX_LINKS }),
  depends: array(record(LINK_ARBS), { maxLength: MAX_LINKS }),
  imported: subarray<string>([...NAMES]),
  installs: subarray<string>([...NAMES]),
  changed: packageArb,
  change: constantFrom<Change>("version", "patch", "peer", "dependency", "direct"),
});

const turned = (locked: Locked): Locked => {
  if (locked === FIRST_BETA) {
    return SECOND_BETA;
  }
  if (locked === SECOND_BETA) {
    return FIRST_BETA;
  }
  return locked;
};

const relinked = <Held extends Link>(link: Held): Held => ({
  ...link,
  target: turned(link.target),
});

const changedPlan = (plan: Plan): Plan => {
  const { edges, depends, changed, change } = plan;
  if (change === "direct") {
    return { ...plan, depends: pipe(depends, Arr.map(relinked)) };
  }
  if (change !== "dependency") {
    return plan;
  }
  const moved = pipe(
    edges,
    Arr.map((edge) => {
      if (edge.from === changed) {
        return relinked(edge);
      }
      return edge;
    }),
  );
  return { ...plan, edges: moved };
};

const idBefore: NameOf = ({ name, version }) => `${name}@${version}`;

const idAfter =
  ({ changed, change }: Plan): NameOf =>
  (locked) => {
    if (locked === changed) {
      return `${locked.name}@${CHANGES[change](locked.version)}`;
    }
    return idBefore(locked);
  };

type LockedLinks = Parameters<typeof reachedIn>[0][number]["links"];

const nameOf = ({ naming, target }: Link): string => CALLED[naming](target);

const linksOf = ({ edges }: Plan, locked: Locked): readonly Link[] =>
  pipe(
    edges,
    Arr.filter(({ from }) => from === locked),
  );

/** @hime5 msch.test.locked-bundles.everything */
const EVERYTHING = pipe(
  PACKAGES,
  Arr.map((target): Link => ({ naming: "own", target })),
);

const textOf = (plan: Plan, idOf: NameOf): string => {
  const linkedTo = (links: readonly Link[]): LockedLinks =>
    pipe(
      links,
      Arr.map((link) => ({ name: nameOf(link), id: idOf(link.target) })),
    );
  const nodes = [
    { id: OTHER_FILE, links: linkedTo(EVERYTHING) },
    { id: OWN_FILE, links: linkedTo(plan.depends) },
    ...pipe(
      PACKAGES,
      Arr.map((locked) => ({ id: idOf(locked), links: linkedTo(linksOf(plan, locked)) })),
    ),
  ];
  const { imported, installs } = plan;
  const reached = reachedIn(nodes, { sources: [{ file: OWN_FILE, imported }], installs });
  return Arr.join(reached, "\n");
};

const bundledIn = ({ installs }: Plan, links: readonly Link[]): readonly Locked[] =>
  pipe(
    links,
    Arr.filter((link) => !Arr.contains(installs, nameOf(link))),
    Arr.map(({ target }) => target),
  );

const importedBy = (plan: Plan): readonly Locked[] => {
  const own = pipe(
    plan.depends,
    Arr.filter((link) => Arr.contains(plan.imported, nameOf(link))),
  );
  return bundledIn(plan, own);
};

const spread = (plan: Plan, reached: readonly Locked[]): readonly Locked[] => {
  const further = pipe(
    reached,
    Arr.flatMap((locked) => bundledIn(plan, linksOf(plan, locked))),
    Arr.difference(reached),
  );
  if (Arr.isReadonlyArrayEmpty(further)) {
    return reached;
  }
  return spread(plan, [...reached, ...further]);
};

const turnsAmong = (bundled: readonly Locked[]): boolean =>
  pipe(
    bundled,
    Arr.some((locked) => turned(locked) !== locked),
  );

const isMoved = (plan: Plan): boolean => {
  const { changed, change } = plan;
  if (change === "peer") {
    return false;
  }
  const imported = importedBy(plan);
  if (change === "direct") {
    return turnsAmong(imported);
  }
  const isTaken = pipe(spread(plan, imported), Arr.contains(changed));
  const isRelinked = turnsAmong(bundledIn(plan, linksOf(plan, changed)));
  return isTaken && (change !== "dependency" || isRelinked);
};

const observedOf = (observations: readonly Observation[]): unknown =>
  pipe(
    Arr.head(observations),
    Option.map(({ value }) => value),
    Option.getOrUndefined,
  );

oracleProperty({
  id: "msch.publish-workspace.locked-bundles",
  owns: ["src/publish-workspace/find-changes/locked-bundles.ts#reachedIn"],
  law: {
    statement:
      "Another version, patch or dependency of a package in pnpm-lock.yaml moves what a bundle takes in exactly when dependencies lead to the package from an imported dependency of the bundled workspace without passing a dependency that the users install. Another version of such an imported dependency moves it as well, and another peer never does. Imported and installed dependencies go by the name that the dependent gives them, which can be another name than the one of the package.",
    authority: AUTHORITY,
    limits:
      "Evaluated on five locked packages, two of them versions of one name, with up to six dependencies between them, each under the name of its package or under one alias, in one bundled workspace beside another one that depends on all of them.",
  },
  histories: {
    arbitrary: planArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: isMoved,
  driver: (plan, observe) => {
    observe("moved", textOf(plan, idBefore) !== textOf(changedPlan(plan), idAfter(plan)));
  },
  check: (_plan, observations, expected) =>
    differs("locked bundles", "taken packages", observedOf(observations), expected) ?? pass,
});
