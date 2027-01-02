import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as Arr, Effect, Option } from "effect";
import { array, boolean, constantFrom, record } from "fast-check";

import { commitOf } from "./provenance.ts";

/** @hime5 msch.test.provenance.runs */
const RUNS = 100;

/** @hime5 msch.test.provenance.replay-seed */
const REPLAY_SEED = 1;

/** @hime5 msch.test.provenance.sha-length */
const SHA_LENGTH = 40;

/** @hime5 msch.test.provenance.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [REPLAY_SEED];

/** @hime5 msch.test.provenance.authority */
const AUTHORITY = "libs/msch/AGENTS.md";

/** @hime5 msch.test.provenance.hex-chars */
const HEX_CHARS: readonly string[] = [
  "0",
  "1",
  "2",
  "3",
  "4",
  "5",
  "6",
  "7",
  "8",
  "9",
  "a",
  "b",
  "c",
  "d",
  "e",
  "f",
];

/** @hime5 msch.test.provenance.field-check */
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

/** @hime5 msch.test.provenance.repo-arb */
const repoArb = constantFrom("example-org/tools", "example-org/site", "acme/ecosystems");

/** @hime5 msch.test.provenance.id-arb */
const idArb = constantFrom("1413881435", "1473813525");

/** @hime5 msch.test.provenance.sha-arb */
const shaArb = array(constantFrom(...HEX_CHARS), {
  minLength: SHA_LENGTH,
  maxLength: SHA_LENGTH,
}).map((chars) => Arr.join(chars, ""));

/** @hime5 msch.test.provenance.plan-arb */
const planArb = record({
  targetRepo: repoArb,
  builtRepo: repoArb,
  targetId: idArb,
  builtId: idArb,
  idKnown: boolean(),
  commit: shaArb,
  validPayload: boolean(),
});

const encodeStatement = (repository: string, repositoryId: string, commit: string): string =>
  btoa(
    `{"predicate":{"buildDefinition":{"resolvedDependencies":[{"uri":"git+https://github.com/${repository}@refs/heads/main","digest":{"gitCommit":"${commit}"}}],"internalParameters":{"github":{"repository_id":"${repositoryId}"}}}}}`,
  );

const payloadFor = (plan: ProvenancePlan): string => {
  if (plan.validPayload) {
    return encodeStatement(plan.builtRepo, plan.builtId, plan.commit);
  }
  return "not-valid-base64!!!";
};

const knownId = (plan: ProvenancePlan): Option.Option<string> => {
  if (plan.idKnown) {
    return Option.some(plan.targetId);
  }
  return Option.none();
};

/** @hime5 msch.test.provenance.plan */
interface ProvenancePlan {
  readonly targetRepo: string;
  readonly builtRepo: string;
  readonly targetId: string;
  readonly builtId: string;
  readonly idKnown: boolean;
  readonly commit: string;
  readonly validPayload: boolean;
}

const sameId = ({ idKnown, targetId, builtId }: ProvenancePlan): boolean =>
  !idKnown || targetId === builtId;

const expectedCommit = (plan: ProvenancePlan): string => {
  if (!plan.validPayload) {
    return "unreadable";
  }
  if (plan.builtRepo === plan.targetRepo && sameId(plan)) {
    return plan.commit;
  }
  return "none";
};

oracleProperty({
  id: "msch.publish-workspace.provenance-commit-of",
  owns: ["src/publish-workspace/read-registry/provenance.ts#commitOf"],
  law: {
    statement:
      "commitOf decodes a base64 SLSA statement and returns the gitCommit when the first resolved dependency URI belongs to the target GitHub repository and, when the target repository id is known, the statement names the same repository id, and returns none otherwise; it fails on a payload it cannot read, so an unreadable statement never passes for one of another repository.",
    authority: AUTHORITY,
    limits:
      "Evaluated on valid single-dependency SLSA statements and malformed base64/JSON payloads.",
  },
  histories: {
    arbitrary: planArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => ({
    commit: expectedCommit(plan),
  }),
  driver: (plan, observe) => {
    const payload = payloadFor(plan);
    return Effect.runPromise(
      Effect.gen(function* runCommitOf() {
        const commit = yield* commitOf(plan.targetRepo, knownId(plan), payload).pipe(
          Effect.map(Option.getOrElse(() => "none")),
          Effect.catchTags({
            EncodingError: () => Effect.succeed("unreadable"),
            SchemaError: () => Effect.succeed("unreadable"),
          }),
        );
        observe("commit", commit);
      }),
    );
  },
  check: (_plan, observations, expected) =>
    checkField({
      observations,
      checkpoint: "commit",
      law: "commitOf repository match",
      expected: expected.commit,
    }),
});
