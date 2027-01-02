import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as Arr, Option, Schema, pipe } from "effect";
import { array, boolean, constantFrom, record, subarray, tuple } from "fast-check";

import { reachedIn } from "./locked-crates.ts";

/** @hime5 msch.test.locked-crates.authority */
const AUTHORITY = "libs/msch/AGENTS.md";

/** @hime5 msch.test.locked-crates.runs */
const RUNS = 200;

/** @hime5 msch.test.locked-crates.replay-seed */
const REPLAY_SEED = 1;

/** @hime5 msch.test.locked-crates.alone */
const ALONE = 1;

/** @hime5 msch.test.locked-crates.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [REPLAY_SEED];

/** @hime5 msch.test.locked-crates.crate */
interface Crate {
  readonly name: string;
  readonly version: string;
  readonly source: Option.Option<string>;
}

const local = (name: string): Crate => ({ name, version: "0.1.0", source: Option.none() });

const fromRegistry = (name: string, version: string): Crate => ({
  name,
  version,
  source: Option.some("registry+https://github.com/rust-lang/crates.io-index"),
});

/** @hime5 msch.test.locked-crates.crates */
const CRATES = [
  local("addon"),
  fromRegistry("base", "1.0.0"),
  fromRegistry("base", "2.0.0"),
  local("core"),
  fromRegistry("core", "1.0.0"),
  local("probe"),
] as const satisfies readonly Crate[];

/** @hime5 msch.test.locked-crates.plan */
interface Plan {
  readonly edges: readonly (readonly [Crate, Crate])[];
  readonly roots: readonly string[];
  readonly changed: Crate;
  readonly isLong: boolean;
}

/** @hime5 msch.test.locked-crates.max-edges */
const MAX_EDGES = 8;

/** @hime5 msch.test.locked-crates.crate-arb */
const crateArb = constantFrom<Crate>(...CRATES);

/** @hime5 msch.test.locked-crates.plan-arb */
const planArb = record({
  edges: array(tuple(crateArb, crateArb), { maxLength: MAX_EDGES }),
  roots: subarray(["addon", "core", "probe"]),
  changed: crateArb,
  isLong: boolean(),
});

/** @hime5 msch.test.locked-crates.json */
const Json = Schema.fromJsonString(Schema.Unknown);

const lineOf = (key: string, value: unknown): string =>
  pipe(
    Schema.encodeOption(Json)(value),
    Option.match({ onNone: () => "", onSome: (json) => `${key} = ${json}` }),
  );

const isAlone = ({ name }: Crate): boolean =>
  pipe(
    CRATES,
    Arr.filter((crate) => crate.name === name),
  ).length === ALONE;

const writtenIn =
  ({ isLong }: Plan) =>
  (crate: Crate): string => {
    const { name, version, source } = crate;
    if (!isLong && isAlone(crate)) {
      return name;
    }
    return pipe(
      source,
      Option.filter(() => isLong),
      Option.match({
        onNone: () => `${name} ${version}`,
        onSome: (own) => `${name} ${version} (${own})`,
      }),
    );
  };

const targetsOf = ({ edges }: Plan, crate: Crate): readonly Crate[] =>
  pipe(
    edges,
    Arr.filter(([from]) => from === crate),
    Arr.map(([, target]) => target),
  );

const tableOf =
  (plan: Plan, checksum: string) =>
  (crate: Crate): string => {
    const requires = pipe(targetsOf(plan, crate), Arr.map(writtenIn(plan)));
    const sum = pipe(
      Option.some(checksum),
      Option.filter(() => crate === plan.changed),
    );
    return Arr.join(
      [
        "[[package]]",
        lineOf("name", crate.name),
        lineOf("version", crate.version),
        ...pipe(
          Option.toArray(crate.source),
          Arr.map((source) => lineOf("source", source)),
        ),
        ...pipe(
          Option.toArray(sum),
          Arr.map((own) => lineOf("checksum", own)),
        ),
        lineOf("dependencies", requires),
      ],
      "\n",
    );
  };

const lockOf = (plan: Plan, checksum: string): string =>
  pipe(CRATES, Arr.map(tableOf(plan, checksum)), Arr.join("\n\n"));

const spread = (plan: Plan, reached: readonly Crate[]): readonly Crate[] => {
  const further = pipe(
    reached,
    Arr.flatMap((crate) => targetsOf(plan, crate)),
    Arr.dedupe,
    Arr.filter((crate) => !Arr.contains(reached, crate)),
  );
  if (Arr.isReadonlyArrayEmpty(further)) {
    return reached;
  }
  return spread(plan, [...reached, ...further]);
};

const compiledIn = (plan: Plan): readonly Crate[] => {
  const own = pipe(
    CRATES,
    Arr.filter(({ name, source }) => Option.isNone(source) && Arr.contains(plan.roots, name)),
  );
  const compiled = spread(plan, own);
  return pipe(
    CRATES,
    Arr.filter((crate) => Arr.contains(compiled, crate)),
  );
};

/** @hime5 msch.test.locked-crates.outcome */
interface Outcome {
  readonly moved: boolean;
  readonly local: readonly string[];
}

const outcomeOf = (plan: Plan): Outcome => {
  const before = reachedIn(lockOf(plan, "before"), plan.roots);
  const after = reachedIn(lockOf(plan, "after"), plan.roots);
  return {
    moved: Arr.join(before.entries, "\n") !== Arr.join(after.entries, "\n"),
    local: before.local,
  };
};

const expectedOf = (plan: Plan): Outcome => {
  const compiled = compiledIn(plan);
  return {
    moved: Arr.contains(compiled, plan.changed),
    local: pipe(
      compiled,
      Arr.filter(({ source }) => Option.isNone(source)),
      Arr.map(({ name }) => name),
    ),
  };
};

const observedOf = (observations: readonly Observation[]): unknown =>
  pipe(
    Arr.head(observations),
    Option.map(({ value }) => value),
    Option.getOrUndefined,
  );

oracleProperty({
  id: "msch.publish-workspace.locked-crates",
  owns: ["src/publish-workspace/find-changes/locked-crates.ts#reachedIn"],
  law: {
    statement:
      "A changed crate of Cargo.lock moves what a workspace compiles exactly when dependencies lead to it from a crate of the workspace, and the crates taken in from the repository are those among the reached ones that have no source.",
    authority: AUTHORITY,
    limits:
      "Evaluated on six locked crates, two names of which stand for two crates, with up to eight dependencies written with or without version and source.",
  },
  histories: {
    arbitrary: planArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: expectedOf,
  driver: (plan, observe) => {
    observe("outcome", outcomeOf(plan));
  },
  check: (_plan, observations, expected) =>
    differs("locked crates", "compiled crates", observedOf(observations), expected) ?? pass,
});
