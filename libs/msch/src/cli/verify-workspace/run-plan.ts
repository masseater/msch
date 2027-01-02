import { Array as Arr, Number as Num, Option, Record as Rec, Schema, pipe } from "effect";

import type { Plan, PlannedTask } from "./verify-plan.ts";

/** @hime5 msch.run-plan.nothing */
const NOTHING = 0;

/** @hime5 msch.run-plan.vacant */
const VACANT = 0;

/** @hime5 msch.run-plan.version */
const VERSION = 1;

/** @hime5 msch.run-plan.baseline */
const Baseline = Schema.Struct({ durationMs: Schema.Finite });

/** @hime5 msch.run-plan.cache */
const Cache = Schema.Struct({ baseline: Schema.optionalKey(Baseline) });

/** @hime5 msch.run-plan.step */
const Step = Schema.Struct({ cache: Schema.optionalKey(Cache) });

/** @hime5 msch.run-plan.task */
const Task = Schema.Struct({
  dependsOn: Schema.String.pipe(Schema.Array, Schema.optionalKey),
  steps: Schema.Array(Step),
});

/** @hime5 msch.run-plan.printed-plan */
const PrintedPlan = Schema.fromJsonString(
  Schema.Struct({ version: Schema.Literal(VERSION), plan: Schema.Record(Schema.String, Task) }),
);

const durationOf = (step: typeof Step.Type): number =>
  pipe(
    Option.fromUndefinedOr(step.cache),
    Option.flatMap(({ baseline }) => Option.fromUndefinedOr(baseline)),
    Option.match({ onNone: () => NOTHING, onSome: ({ durationMs }) => durationMs }),
  );

const plannedTaskOf = ({ dependsOn, steps }: typeof Task.Type): PlannedTask => ({
  dependsOn: dependsOn ?? [],
  durationMs: Num.sumAll(pipe(steps, Arr.map(durationOf))),
  runs: steps.length > VACANT,
});

export const planOf = (text: string): Option.Option<Plan> =>
  pipe(
    Schema.decodeOption(PrintedPlan)(text),
    Option.map(({ plan }) => pipe(plan, Rec.map(plannedTaskOf))),
  );
