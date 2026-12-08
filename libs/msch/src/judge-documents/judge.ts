import type { Effect } from "effect";

import type { Verdict } from "./verdict.ts";

/** @internal */
export interface JudgeIdentity {
  readonly model: string;
  readonly promptVersion: number;
}

/** @internal */
export interface Judge<Input, Requirements> {
  readonly identity: JudgeIdentity;
  readonly judge: (input: Input) => Effect.Effect<Verdict, never, Requirements>;
}
