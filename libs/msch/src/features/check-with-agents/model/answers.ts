import { Schema } from "effect";

const HypothesisSchema = Schema.Struct({
  paths: Schema.Array(Schema.String),
  question: Schema.String,
});

/** @internal */
export type Hypothesis = typeof HypothesisSchema.Type;

/** @internal */
export const Plan = Schema.Struct({ hypotheses: Schema.Array(HypothesisSchema) });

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

/** @internal */
export const Investigation = Schema.Struct({ findings: Schema.Array(FindingSchema) });

/** @internal */
export const Rebuttal = Schema.Struct({ upheld: Schema.Boolean, reason: Schema.String });
