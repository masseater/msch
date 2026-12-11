import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as Arr, Effect, Option, pipe } from "effect";
import { array, boolean, constantFrom, record } from "fast-check";

import { commitOf } from "./provenance.ts";

/** @hime5 msch.test.provenance.runs */
const RUNS = 100;

/** @hime5 msch.test.provenance.one */
const ONE = 1;

/** @hime5 msch.test.provenance.sha-length */
const SHA_LENGTH = 40;

/** @hime5 msch.test.provenance.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [ONE];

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

/** @hime5 msch.test.provenance.sha-arb */
const shaArb = array(constantFrom(...HEX_CHARS), {
  minLength: SHA_LENGTH,
  maxLength: SHA_LENGTH,
}).map((chars) => Arr.join(chars, ""));

/** @hime5 msch.test.provenance.plan-arb */
const planArb = record({
  targetRepo: repoArb,
  builtRepo: repoArb,
  commit: shaArb,
  validPayload: boolean(),
});

const encodeStatement = (repository: string, commit: string): string =>
  btoa(
    `{"predicate":{"buildDefinition":{"resolvedDependencies":[{"uri":"git+https://github.com/${repository}@refs/heads/main","digest":{"gitCommit":"${commit}"}}]}}}`,
  );

const payloadFor = (validPayload: boolean, repository: string, commit: string): string => {
  if (validPayload) {
    return encodeStatement(repository, commit);
  }
  return "not-valid-base64!!!";
};

/** @hime5 msch.test.provenance.plan */
interface ProvenancePlan {
  readonly targetRepo: string;
  readonly builtRepo: string;
  readonly commit: string;
  readonly validPayload: boolean;
}

const expectedCommit = ({
  validPayload,
  targetRepo,
  builtRepo,
  commit,
}: ProvenancePlan): string => {
  if (validPayload && builtRepo === targetRepo) {
    return commit;
  }
  return "none";
};

oracleProperty({
  id: "msch.publish-workspace.provenance-commit-of",
  owns: ["src/publish-workspace/provenance.ts#commitOf"],
  law: {
    statement:
      "commitOf decodes a base64 SLSA statement and returns the gitCommit when the first resolved dependency URI belongs to the target GitHub repository, and none otherwise or on invalid payloads.",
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
    const payload = payloadFor(plan.validPayload, plan.builtRepo, plan.commit);
    return Effect.runPromise(
      Effect.gen(function* runCommitOf() {
        const found = yield* commitOf(plan.targetRepo)(payload);
        observe(
          "commit",
          pipe(
            found,
            Option.getOrElse(() => "none"),
          ),
        );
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
