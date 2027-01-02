import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import {
  Array as Arr,
  Number as Num,
  Option,
  Record as Rec,
  Schema,
  String as Str,
  pipe,
} from "effect";
import { array, constantFrom, dictionary, integer, option, record } from "fast-check";

import { planOf } from "./run-plan.ts";
import type { Plan } from "./verify-plan.ts";

/** @hime5 msch.test.run-plan.runs */
const RUNS = 100;

/** @hime5 msch.test.run-plan.lowest */
const LOWEST = 0;

/** @hime5 msch.test.run-plan.start */
const START = 0;

/** @hime5 msch.test.run-plan.nothing */
const NOTHING = 0;

/** @hime5 msch.test.run-plan.vacant */
const VACANT = 0;

/** @hime5 msch.test.run-plan.replay-seed */
const REPLAY_SEED = 1;

/** @hime5 msch.test.run-plan.at-least */
const AT_LEAST = 1;

/** @hime5 msch.test.run-plan.plan-version */
const PLAN_VERSION = 1;

/** @hime5 msch.test.run-plan.cut-tail */
const CUT_TAIL = 1;

/** @hime5 msch.test.run-plan.next-version */
const NEXT_VERSION = 2;

/** @hime5 msch.test.run-plan.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [REPLAY_SEED];

/** @hime5 msch.test.run-plan.authority */
const AUTHORITY =
  "the JSON Schema that the $schema key of vp run --dry-run --json names, whose version changes only for a breaking change";

/** @hime5 msch.test.run-plan.unread */
const UNREAD = "no plan";

/** @hime5 msch.test.run-plan.json */
const Json = Schema.fromJsonString(Schema.Unknown);

/** @hime5 msch.test.run-plan.names */
const NAMES = ["verify", "lint", "libs/app#test"] as const;

/** @hime5 msch.test.run-plan.damages */
const DAMAGES = ["before", "after", "cut", "version", "steps", "plan"] as const;

type Damage = (typeof DAMAGES)[number];

/** @hime5 msch.test.run-plan.task */
interface Task {
  readonly dependsOn: readonly string[];
  readonly steps: readonly (number | null)[];
}

/** @hime5 msch.test.run-plan.tasks */
type Tasks = Readonly<Record<string, Task>>;

/** @hime5 msch.test.run-plan.name-arb */
const nameArb = constantFrom(...NAMES);

/** @hime5 msch.test.run-plan.step-arb */
const stepArb = option(integer({ min: LOWEST, max: 5000 }));

/** @hime5 msch.test.run-plan.task-arb */
const taskArb = record({
  dependsOn: array(nameArb, { maxLength: 2 }),
  steps: array(stepArb, { maxLength: 3 }),
});

/** @hime5 msch.test.run-plan.tasks-arb */
const tasksArb = dictionary(nameArb, taskArb, { minKeys: AT_LEAST });

const jsonText = (value: unknown): string =>
  Option.getOrElse(Schema.encodeOption(Json)(value), () => "");

const observedAt = (observations: readonly Observation[], checkpoint: string): unknown => {
  for (const entry of observations) {
    if (entry.checkpoint === checkpoint) {
      return entry.value;
    }
  }
  return { missingCheckpoint: checkpoint };
};

const stepJson = (durationMs: number | null): unknown => {
  if (durationMs === null) {
    return { program: "echo" };
  }
  return { program: "node", cache: { status: "hit", baseline: { durationMs } } };
};

const taskJson = ({ dependsOn, steps }: Task, name: string): Readonly<Record<string, unknown>> => {
  const task = { package: ".", name, steps: pipe(steps, Arr.map(stepJson)) };
  if (Arr.isReadonlyArrayEmpty(dependsOn)) {
    return task;
  }
  return { ...task, dependsOn };
};

const printed = (tasks: Tasks): Readonly<Record<string, unknown>> => ({
  $schema: "file:///tmp/run-plan.json",
  version: PLAN_VERSION,
  workspaceRoot: "/work",
  plan: pipe(tasks, Rec.map(taskJson)),
});

const damaged = (tasks: Tasks, damage: Damage): string => {
  const whole = printed(tasks);
  const text = jsonText(whole);
  const texts: Readonly<Record<Damage, string>> = {
    before: `the config is loaded\n${text}`,
    after: `${text}\nthe config is closed`,
    cut: pipe(text, Str.slice(START, text.length - CUT_TAIL)),
    version: jsonText({ ...whole, version: NEXT_VERSION }),
    steps: jsonText({
      ...whole,
      plan: pipe(
        tasks,
        Rec.map(({ dependsOn }) => ({ dependsOn })),
      ),
    }),
    plan: jsonText({ version: PLAN_VERSION }),
  };
  return texts[damage];
};

const expectedPlan = (tasks: Tasks): Plan =>
  pipe(
    tasks,
    Rec.map(({ dependsOn, steps }) => ({
      dependsOn,
      durationMs: Num.sumAll(
        pipe(
          steps,
          Arr.map((step) => step ?? NOTHING),
        ),
      ),
      runs: steps.length > VACANT,
    })),
  );

const readOf = (text: string): Plan | string => Option.getOrElse(planOf(text), () => UNREAD);

const checkPlan = (observations: readonly Observation[], law: string, expected: unknown): Verdict =>
  differs("plan", law, observedAt(observations, "plan"), expected) ?? pass;

oracleProperty({
  id: "msch.run-plan.read",
  owns: ["src/cli/verify-workspace/run-plan.ts#planOf"],
  law: {
    statement:
      "planOf reads from the output of vp run --dry-run --json every task with the tasks it depends on, the summed duration of its cached steps, and whether it has a step at all.",
    authority: AUTHORITY,
    limits: "Evaluated on generated plans of up to three tasks with up to three steps each.",
  },
  histories: { arbitrary: record({ tasks: tasksArb }), runs: RUNS, fixedSeeds: FIXED_SEEDS },
  model: ({ tasks }) => expectedPlan(tasks),
  driver: ({ tasks }, observe) => {
    const text = jsonText(printed(tasks));
    observe("plan", readOf(text));
  },
  check: (_plan, observations, expected) => checkPlan(observations, "printed plan", expected),
});

oracleProperty({
  id: "msch.run-plan.refused",
  owns: ["src/cli/verify-workspace/run-plan.ts#planOf"],
  law: {
    statement:
      "planOf returns no plan for an output that is not exactly one plan of the version it knows, so that a verify which cannot tell what to run never passes as one that had nothing to run.",
    authority: AUTHORITY,
    limits:
      "Evaluated on generated plans with text before or after them, cut short, of another version, without steps or without the plan itself.",
  },
  histories: {
    arbitrary: record({ tasks: tasksArb, damage: constantFrom(...DAMAGES) }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (): Plan | string => UNREAD,
  driver: ({ tasks, damage }, observe) => {
    const text = damaged(tasks, damage);
    observe("plan", readOf(text));
  },
  check: (_plan, observations, expected) => checkPlan(observations, "damaged output", expected),
});
