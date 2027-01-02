import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as Arr, Option, pipe } from "effect";
import { array, boolean, constantFrom, record } from "fast-check";

import { bundleErrorDetail } from "./bundle-error.ts";

/** @hime5 msch.test.bundle-error.runs */
const RUNS = 100;

/** @hime5 msch.test.bundle-error.replay-seed */
const REPLAY_SEED = 1;

/** @hime5 msch.test.bundle-error.max-lines */
const MAX_LINES = 6;

/** @hime5 msch.test.bundle-error.shown */
const SHOWN = 3;

/** @hime5 msch.test.bundle-error.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [REPLAY_SEED];

/** @hime5 msch.test.bundle-error.no-detail */
const NO_DETAIL = "Run the bundle to see the error.";

/** @hime5 msch.test.bundle-error.reported-line */
interface ReportedLine {
  readonly coded: boolean;
  readonly colored: boolean;
  readonly text: string;
}

/** @hime5 msch.test.bundle-error.line-arb */
const lineArb = record({
  coded: boolean(),
  colored: boolean(),
  text: constantFrom("could not resolve 'a'", "b is not exported", "the disk is full"),
});

const plainOf = ({ coded, text }: ReportedLine): string => {
  if (coded) {
    return `[UNRESOLVED_IMPORT] ${text}`;
  }
  return text;
};

const printedOf = (line: ReportedLine): string => {
  if (line.colored) {
    return `  \u001B[31m${plainOf(line)}\u001B[0m`;
  }
  return plainOf(line);
};

const shownOf = (lines: readonly ReportedLine[]): string =>
  pipe(
    lines,
    Arr.filter(({ coded }) => coded),
    Arr.take(SHOWN),
    Arr.match({
      onEmpty: () =>
        pipe(Arr.head(lines), Option.match({ onNone: () => NO_DETAIL, onSome: plainOf })),
      onNonEmpty: (coded) => pipe(coded, Arr.map(plainOf), Arr.join(" ")),
    }),
  );

const checkDetail = (observations: readonly Observation[], detail: string): Verdict =>
  pipe(
    observations,
    Arr.map(({ value }) => differs("detail", "coded lines first", value, detail) ?? pass),
    Arr.findFirst((verdict) => verdict !== pass),
    Option.getOrElse(() => pass),
  );

oracleProperty({
  id: "msch.bundle-error.detail",
  owns: ["src/bundle-error/bundle-error.ts#bundleErrorDetail"],
  law: {
    statement:
      "bundleErrorDetail shows the first three lines that carry an error code without colors, or the first line after the header when none does.",
    authority: "libs/msch/src/bundle-error.ts",
    limits: "Evaluated on generated messages of up to six lines below the header.",
  },
  histories: {
    arbitrary: record({
      lines: array(lineArb, { maxLength: MAX_LINES }),
      thrown: boolean(),
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: ({ lines }) => ({ detail: shownOf(lines) }),
  driver: ({ lines, thrown }, observe) => {
    const message = pipe(lines, Arr.map(printedOf), Arr.prepend("Build failed"), Arr.join("\n"));
    if (thrown) {
      observe("detail", bundleErrorDetail(new Error(message)));
      return;
    }
    observe("detail", bundleErrorDetail(message));
  },
  check: (_plan, observations, { detail }) => checkDetail(observations, detail),
});
