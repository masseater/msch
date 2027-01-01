import { differs, oracleProperty, pass } from "@tanstack/oracles";
import { Array as Arr, pipe } from "effect";
import { constantFrom, record, subarray } from "fast-check";

import { isShipped } from "./shipped-files.ts";

/** @hime5 msch.test.shipped-files.runs */
const RUNS = 200;

/** @hime5 msch.test.shipped-files.fixed-seed */
const FIXED_SEED = 1;

/** @hime5 msch.test.shipped-files.unshipped-directories */
const UNSHIPPED_DIRECTORIES: readonly string[] = ["fixtures", "__tests__", "test", "tests"];

/** @hime5 msch.test.shipped-files.shipped-directories */
const SHIPPED_DIRECTORIES: readonly string[] = ["libs", "src", "testing", "fixtures-kit"];

/** @hime5 msch.test.shipped-files.names */
const NAMES = [
  { name: "a.ts", shipped: true },
  { name: "package.json", shipped: true },
  { name: "README.md", shipped: true },
  { name: "tests.ts", shipped: true },
  { name: "a.test-helper.ts", shipped: true },
  { name: "a.test.ts", shipped: false },
  { name: "AGENTS.md", shipped: false },
  { name: "CLAUDE.md", shipped: false },
  { name: "CHANGELOG.md", shipped: false },
];

oracleProperty({
  id: "msch.shipped-files.is-shipped",
  owns: ["src/shipped-files/shipped-files.ts#isShipped"],
  law: {
    statement:
      "isShipped leaves out tests, agent and change documents, and every file below a test or fixture directory, and keeps names and directories that only resemble those.",
    authority: "libs/msch/AGENTS.md",
    limits: "Evaluated on generated paths over representative names and directories.",
  },
  histories: {
    arbitrary: record({
      directories: subarray([...SHIPPED_DIRECTORIES, ...UNSHIPPED_DIRECTORIES]),
      file: constantFrom(...NAMES),
    }),
    runs: RUNS,
    fixedSeeds: [FIXED_SEED],
  },
  model: ({ directories, file }) =>
    file.shipped &&
    !pipe(
      directories,
      Arr.some((directory) => Arr.contains(UNSHIPPED_DIRECTORIES, directory)),
    ),
  driver: ({ directories, file }, observe) => {
    const path = pipe([...directories, file.name], Arr.join("/"));
    observe("shipped", isShipped(path));
  },
  check: (_plan, observations, expected) => {
    const observed = pipe(
      observations,
      Arr.map(({ value }) => value),
    );
    return differs("shipped", "isShipped file classification", observed, [expected]) ?? pass;
  },
});
