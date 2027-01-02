import { SKILLS_END, SKILLS_START } from "@r_masseater/msch-vocabulary";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as Arr, Effect, pipe } from "effect";
import { boolean, constantFrom, integer, record } from "fast-check";

import { enumerationSignals } from "./enumeration-signals.ts";
import type { Signal } from "./enumeration-signals.ts";

/** @hime5 msch.test.enumeration-signals.runs */
const RUNS = 100;

/** @hime5 msch.test.enumeration-signals.vacant */
const VACANT = 0;

/** @hime5 msch.test.enumeration-signals.head-index */
const HEAD_INDEX = 0;

/** @hime5 msch.test.enumeration-signals.replay-seed */
const REPLAY_SEED = 1;

/** @hime5 msch.test.enumeration-signals.at-least */
const AT_LEAST = 1;

/** @hime5 msch.test.enumeration-signals.most-distinct-unflagged */
const MOST_DISTINCT_UNFLAGGED = 2;

/** @hime5 msch.test.enumeration-signals.most-unflagged-rows */
const MOST_UNFLAGGED_ROWS = 3;

/** @hime5 msch.test.enumeration-signals.most-distinct */
const MOST_DISTINCT = 4;

/** @hime5 msch.test.enumeration-signals.fewest-flagged-links */
const FEWEST_FLAGGED_LINKS = 5;

/** @hime5 msch.test.enumeration-signals.most-rows */
const MOST_ROWS = 6;

/** @hime5 msch.test.enumeration-signals.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [REPLAY_SEED];

/** @hime5 msch.test.enumeration-signals.authority */
const AUTHORITY =
  "libs/msch/src/check-skill-enumerations/enumeration-signals.ts and repository#2281";

/** @hime5 msch.test.enumeration-signals.entities */
const ENTITIES: readonly string[] = [
  "alpha-check",
  "beta-check",
  "gamma-check",
  "delta-check",
  "epsilon-check",
  "cogload",
  "house-skills",
];

/** @hime5 msch.test.enumeration-signals.mode-options */
const MODE_OPTIONS: readonly string[] = ["one", "two", "three", "four"];

/** @hime5 msch.test.enumeration-signals.newline */
const NEWLINE = "\n";

/** @hime5 msch.test.enumeration-signals.field-check */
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

const observeFlagged = (
  observe: (checkpoint: string, value: unknown) => void,
  signals: Effect.Effect<readonly Signal[]>,
): Promise<void> =>
  signals.pipe(
    Effect.flatMap((found) =>
      Effect.sync(() => {
        observe("flagged", found.length > VACANT);
      }),
    ),
    Effect.runPromise,
  );

const proseBodyLines = (
  mode: "inline" | "table" | "list",
  picked: readonly string[],
): readonly string[] => {
  if (mode === "inline") {
    const mentions = pipe(
      picked,
      Arr.map((entity) => `\`${entity}\``),
      Arr.join(" and "),
    );
    return [`run ${mentions} in order`];
  }
  if (mode === "table") {
    const rows = pipe(
      picked,
      Arr.map((entity) => `| \`/p:${entity}\` | text |`),
    );
    return ["| a | b |", "| --- | --- |", ...rows];
  }
  return pipe(
    picked,
    Arr.map((entity) => `- ${entity}: text`),
  );
};

const flagCommandText = (file: string, fenced: boolean, command: string): string => {
  if (file !== "usecase.md") {
    return `const cmd = "${command}";`;
  }
  if (fenced) {
    return Arr.join(["```sh", command, "```"], NEWLINE);
  }
  return `\`${command}\``;
};

const codeArraySnippet = (
  shape: "strings" | "paths" | "objects",
  picked: readonly string[],
): string => {
  if (shape === "strings") {
    const items = pipe(
      picked,
      Arr.map((entity) => `"${entity}"`),
      Arr.join(", "),
    );
    return `const roots = [${items}];`;
  }
  if (shape === "paths") {
    const items = pipe(
      picked,
      Arr.map((entity) => `join(dir, "${entity}")`),
      Arr.join(", "),
    );
    return `const roots = [${items}];`;
  }
  const items = pipe(
    picked,
    Arr.map((entity) => `{ skill: '${entity}' }`),
    Arr.join(", "),
  );
  return `const rules = [${items}];`;
};

oracleProperty({
  id: "msch.enumeration-signals.markdown-prose",
  owns: ["src/check-skill-enumerations/enumeration-signals.ts#enumerationSignals"],
  law: {
    statement:
      "In markdown prose, enumerationSignals flags a single line naming more than 3 skills unless fenced, and flags a table or list of 5 or more consecutive skill rows unless inside a generated skills block.",
    authority: AUTHORITY,
    limits:
      "Evaluated on generated inline mentions, markdown tables, and bullet lists with 1..6 entities.",
  },
  histories: {
    arbitrary: record({
      mode: constantFrom("inline", "table", "list"),
      count: integer({ min: AT_LEAST, max: MOST_ROWS }),
      fenced: boolean(),
      generated: boolean(),
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => {
    if (plan.mode === "inline") {
      return { flagged: !plan.fenced && !plan.generated && plan.count > MOST_UNFLAGGED_ROWS };
    }
    return { flagged: !plan.fenced && !plan.generated && plan.count >= FEWEST_FLAGGED_LINKS };
  },
  driver: (plan, observe) => {
    let lines = proseBodyLines(plan.mode, Arr.take(ENTITIES, plan.count));
    if (plan.fenced) {
      lines = ["```", ...lines, "```"];
    }
    if (plan.generated) {
      lines = [SKILLS_START, ...lines, SKILLS_END];
    }
    return observeFlagged(
      observe,
      enumerationSignals(ENTITIES)("README.md", Arr.join(lines, NEWLINE)),
    );
  },
  check: (_plan, observations, expected) =>
    checkField({
      observations,
      checkpoint: "flagged",
      law: "markdown prose enumeration detection",
      expected: expected.flagged,
    }),
});

oracleProperty({
  id: "msch.enumeration-signals.repeated-flags",
  owns: ["src/check-skill-enumerations/enumeration-signals.ts#enumerationSignals"],
  law: {
    statement:
      "enumerationSignals flags a CLI flag given more than 2 distinct values on the same line, in both prose and fenced code blocks, while ignoring duplicate values and flags with 1 or 2 distinct values.",
    authority: AUTHORITY,
    limits: "Evaluated on generated --server invocations with 1..4 distinct values.",
  },
  histories: {
    arbitrary: record({
      distinctCount: integer({ min: AT_LEAST, max: MOST_DISTINCT }),
      repeatFirst: boolean(),
      fenced: boolean(),
      file: constantFrom("usecase.md", "script.ts"),
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => ({
    flagged: plan.distinctCount > MOST_DISTINCT_UNFLAGGED,
  }),
  driver: (plan, observe) => {
    const values = Arr.take(MODE_OPTIONS, plan.distinctCount);
    const allValues = [...values];
    if (plan.repeatFirst && values.length > VACANT) {
      allValues.push(values[HEAD_INDEX] ?? "one");
    }
    const args = pipe(
      allValues,
      Arr.map((value) => `--server ${value}`),
      Arr.join(" "),
    );
    const text = flagCommandText(plan.file, plan.fenced, `tool ${args} --seed 1`);
    return observeFlagged(observe, enumerationSignals(ENTITIES)(plan.file, text));
  },
  check: (_plan, observations, expected) =>
    checkField({
      observations,
      checkpoint: "flagged",
      law: "repeated flag value enumeration detection",
      expected: expected.flagged,
    }),
});

oracleProperty({
  id: "msch.enumeration-signals.code-arrays",
  owns: ["src/check-skill-enumerations/enumeration-signals.ts#enumerationSignals"],
  law: {
    statement:
      "In non-markdown code files, enumerationSignals flags flat arrays listing more than 3 skill names as string literals or path calls, while ignoring shorter arrays and object-entry rule tables.",
    authority: AUTHORITY,
    limits: "Evaluated on generated TypeScript array literals with 1..6 entities.",
  },
  histories: {
    arbitrary: record({
      shape: constantFrom("strings", "paths", "objects"),
      count: integer({ min: AT_LEAST, max: MOST_ROWS }),
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => ({
    flagged: plan.shape !== "objects" && plan.count > MOST_UNFLAGGED_ROWS,
  }),
  driver: (plan, observe) => {
    const code = codeArraySnippet(plan.shape, Arr.take(ENTITIES, plan.count));
    return observeFlagged(observe, enumerationSignals(ENTITIES)("list.test.ts", code));
  },
  check: (_plan, observations, expected) =>
    checkField({
      observations,
      checkpoint: "flagged",
      law: "code array enumeration detection",
      expected: expected.flagged,
    }),
});
