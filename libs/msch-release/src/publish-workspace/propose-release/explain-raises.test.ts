import { differs, oracleProperty, pass } from "@tanstack/oracles";
import { Array as Arr, pipe } from "effect";
import { integer } from "fast-check";

import { explainRaises } from "./explain-raises.ts";

/** @hime5 msch.test.explain-raises.runs */
const RUNS = 100;

/** @hime5 msch.test.explain-raises.count-start */
const COUNT_START = 1;

/** @hime5 msch.test.explain-raises.at-least */
const AT_LEAST = 1;

/** @hime5 msch.test.explain-raises.replay-seed */
const REPLAY_SEED = 1;

/** @hime5 msch.test.explain-raises.shown */
const SHOWN = 10;

/** @hime5 msch.test.explain-raises.most */
const MOST = 30;

const reasonsUpTo = (count: number): readonly string[] =>
  pipe(
    Arr.range(COUNT_START, count),
    Arr.map((index) => `fix(a): @scope/b の ${String(index)} を直す`),
  );

const hiddenLine = (count: number): readonly string[] => {
  if (count <= SHOWN) {
    return [];
  }
  return [`  - ほか ${String(count - SHOWN)} 件`];
};

oracleProperty({
  id: "msch.publish-workspace.explain-raises",
  owns: ["src/publish-workspace/propose-release/explain-raises.ts#explainRaises"],
  law: {
    statement:
      "explainRaises lists up to ten reasons below the line of each raise, counts the reasons that it leaves out, and writes no mention that GitHub would notify.",
    authority: "libs/msch/skills/release-msch-workspace/SKILL.md",
    limits: "Evaluated on one raise with one to thirty distinct reasons.",
  },
  histories: {
    arbitrary: integer({ min: AT_LEAST, max: MOST }),
    runs: RUNS,
    fixedSeeds: [REPLAY_SEED],
  },
  model: (count) => {
    const shown = Math.min(count, SHOWN);
    return Arr.join(
      [
        "- a: 1.0.0 → 1.0.1",
        ...pipe(
          Arr.range(COUNT_START, shown),
          Arr.map((index) => `  - fix(a): @&#8203;scope/b の ${String(index)} を直す`),
        ),
        ...hiddenLine(count),
      ],
      "\n",
    );
  },
  driver: (count, observe) => {
    observe(
      "text",
      explainRaises([
        {
          name: "a",
          directory: "libs/a",
          from: "1.0.0",
          to: "1.0.1",
          reasons: reasonsUpTo(count),
          manifest: { path: "libs/a/package.json", text: "" },
        },
      ]),
    );
  },
  check: (_count, observations, expected) => {
    const texts = pipe(
      observations,
      Arr.map(({ value }) => value),
    );
    return differs("text", "explainRaises text", texts, [expected]) ?? pass;
  },
});
