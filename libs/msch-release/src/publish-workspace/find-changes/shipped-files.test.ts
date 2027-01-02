import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as Arr, pipe } from "effect";
import { array, constantFrom, record } from "fast-check";

import { entriesIn } from "./change-log.ts";
import { shippedMessages } from "./shipped-files.ts";

/** @hime5 msch.test.shipped-messages.runs */
const RUNS = 100;

/** @hime5 msch.test.shipped-messages.lowest */
const LOWEST = 0;

/** @hime5 msch.test.shipped-messages.replay-seed */
const REPLAY_SEED = 1;

/** @hime5 msch.test.shipped-messages.at-least */
const AT_LEAST = 1;

/** @hime5 msch.test.shipped-messages.max-commits */
const MAX_COMMITS = 5;

/** @hime5 msch.test.shipped-messages.max-files */
const MAX_FILES = 3;

/** @hime5 msch.test.shipped-messages.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [REPLAY_SEED];

/** @hime5 msch.test.shipped-messages.authority */
const AUTHORITY = "libs/msch/AGENTS.md";

/** @hime5 msch.test.shipped-messages.file-case */
interface FileCase {
  readonly path: string;
  readonly shipped: boolean;
  readonly inTargetPaths: boolean;
}

/** @hime5 msch.test.shipped-messages.file-cases */
const FILE_CASES: readonly FileCase[] = [
  { path: "libs/msch/src/a.ts", shipped: true, inTargetPaths: true },
  { path: "libs/shared/src/b.ts", shipped: true, inTargetPaths: true },
  { path: "libs/msch/src/a.test.ts", shipped: false, inTargetPaths: true },
  { path: "libs/msch/AGENTS.md", shipped: false, inTargetPaths: true },
  { path: "libs/msch-extra/src/a.ts", shipped: true, inTargetPaths: false },
  { path: "libs/mdlct/fixtures/intent/input/package.json", shipped: false, inTargetPaths: false },
  { path: "libs/mdlct/package.json", shipped: true, inTargetPaths: false },
];

/** @hime5 msch.test.shipped-messages.target-paths */
const TARGET_PATHS: readonly string[] = ["libs/msch", "libs/shared"];

/** @hime5 msch.test.shipped-messages.field-check */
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

/** @hime5 msch.test.shipped-messages.file-case-arb */
const fileCaseArb = constantFrom(...FILE_CASES);

/** @hime5 msch.test.shipped-messages.message-arb */
const messageArb = constantFrom(
  "feat(msch): add a check",
  "test(msch): cover it",
  "docs: guide",
  "fix(shared): bundled part",
);

/** @hime5 msch.test.shipped-messages.commit-arb */
const commitArb = record({
  message: messageArb,
  files: array(fileCaseArb, { minLength: AT_LEAST, maxLength: MAX_FILES }),
});

/** @hime5 msch.test.shipped-messages.shipped-plan-arb */
const shippedPlanArb = record({
  commits: array(commitArb, { minLength: LOWEST, maxLength: MAX_COMMITS }),
});

const formatGitRecord = (message: string, files: readonly string[]): string =>
  `\u001E${message}\n\u001F\u0000\n${Arr.join(files, "\u0000")}\u0000`;

oracleProperty({
  id: "msch.publish-workspace.shipped-messages",
  owns: [
    "src/publish-workspace/find-changes/shipped-files.ts#shippedMessages",
    "src/publish-workspace/find-changes/change-log.ts#entriesIn",
  ],
  law: {
    statement:
      "shippedMessages keeps only commit messages that touch at least one shipped file inside the target paths.",
    authority: AUTHORITY,
    limits:
      "Evaluated on generated git log records over representative shipped, test, doc, fixture, and sibling-prefix paths.",
  },
  histories: {
    arbitrary: shippedPlanArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => ({
    messages: pipe(
      plan.commits,
      Arr.filter((commit) =>
        pipe(
          commit.files,
          Arr.some((file) => file.shipped && file.inTargetPaths),
        ),
      ),
      Arr.map((commit) => commit.message),
    ),
  }),
  driver: (plan, observe) => {
    const log = pipe(
      plan.commits,
      Arr.map((commit) =>
        formatGitRecord(
          commit.message,
          pipe(
            commit.files,
            Arr.map((file) => file.path),
          ),
        ),
      ),
      Arr.join(""),
    );
    observe("messages", [...shippedMessages(entriesIn(log), TARGET_PATHS)]);
  },
  check: (_plan, observations, expected) =>
    checkField({
      observations,
      checkpoint: "messages",
      law: "shippedMessages commit filtering",
      expected: expected.messages,
    }),
});
