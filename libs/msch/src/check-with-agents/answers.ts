import { Schema } from "effect";

/** @hime5 msch.answers.hypothesis-schema */
const HypothesisSchema = Schema.Struct({
  paths: Schema.Array(Schema.String),
  question: Schema.String,
});

/** @internal */
export type Hypothesis = typeof HypothesisSchema.Type;

/**
 * @hime5 msch.answers.plan
 * @internal
 */
export const Plan = Schema.Struct({ hypotheses: Schema.Array(HypothesisSchema) });

/** @hime5 msch.answers.finding-schema */
const FindingSchema = Schema.Struct({
  file: Schema.String,
  quote: Schema.String,
  problem: Schema.String,
  evidence: Schema.String,
  fix: Schema.String,
  check: Schema.String,
});

/** @internal */
export type AgentFinding = typeof FindingSchema.Type;

/**
 * @hime5 msch.answers.investigation
 * @internal
 */
export const Investigation = Schema.Struct({ findings: Schema.Array(FindingSchema) });

/**
 * @hime5 msch.answers.rebuttal
 * @internal
 */
export const Rebuttal = Schema.Struct({ upheld: Schema.Boolean, reason: Schema.String });
