import type { Effect } from "effect";

import type { Verdict } from "./verdict.ts";

/**
 * Model and prompt version behind a judge's answers, part of the cache key so a changed judge asks
 * again.
 * @internal
 */
export interface JudgeIdentity {
  readonly model: string;
  readonly promptVersion: number;
}

/**
 * A model that reads a rule and a file and answers with a verdict, together with what identifies
 * its answers.
 * @internal
 */
export interface Judge<Input, Requirements> {
  readonly identity: JudgeIdentity;
  readonly judge: (input: Input) => Effect.Effect<Verdict, never, Requirements>;
}
