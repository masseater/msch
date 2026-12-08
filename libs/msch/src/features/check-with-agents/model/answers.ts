import { Schema } from "effect";

/** A question for one investigator agent, with the paths to start from. */
const HypothesisSchema = Schema.Struct({
  paths: Schema.Array(Schema.String),
  question: Schema.String,
});

/**
 * A suspected problem the planning agent asks one investigator to examine.
 * @internal
 */
export type Hypothesis = typeof HypothesisSchema.Type;

/**
 * Answer of the planning agent: the questions to investigate next.
 * @internal
 */
export const Plan = Schema.Struct({ hypotheses: Schema.Array(HypothesisSchema) });

/** A confirmed problem with the exact quote, evidence, fix and a possible static check. */
const FindingSchema = Schema.Struct({
  file: Schema.String,
  quote: Schema.String,
  problem: Schema.String,
  evidence: Schema.String,
  fix: Schema.String,
  check: Schema.String,
});

/**
 * A problem an investigator agent confirmed in the repository.
 * @internal
 */
export type AgentFinding = typeof FindingSchema.Type;

/**
 * Answer of an investigator agent: the problems it confirmed.
 * @internal
 */
export const Investigation = Schema.Struct({ findings: Schema.Array(FindingSchema) });

/**
 * Answer of the agent that tries to refute a finding: whether it stands and why.
 * @internal
 */
export const Rebuttal = Schema.Struct({ upheld: Schema.Boolean, reason: Schema.String });
