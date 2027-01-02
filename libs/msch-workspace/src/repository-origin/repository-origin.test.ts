import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Option } from "effect";
import { constantFrom, record } from "fast-check";

import { originOf } from "./repository-origin.ts";

/** @hime5 msch.test.repository-origin.runs */
const RUNS = 100;

/** @hime5 msch.test.repository-origin.replay-seed */
const REPLAY_SEED = 1;

/** @hime5 msch.test.repository-origin.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [REPLAY_SEED];

/** @hime5 msch.test.repository-origin.authority */
const AUTHORITY = "libs/msch/AGENTS.md and repository#2281 Section 4";

/** @hime5 msch.test.repository-origin.owners */
const OWNERS: readonly string[] = ["example-org", "sample-org", "acme"];

/** @hime5 msch.test.repository-origin.repos */
const REPOS: readonly string[] = ["tools", "ecosystems", "skills"];

const observedAt = (observations: readonly Observation[], checkpoint: string): unknown => {
  for (const entry of observations) {
    if (entry.checkpoint === checkpoint) {
      return entry.value;
    }
  }
  return { missingCheckpoint: checkpoint };
};

const checkResult = (
  observations: readonly Observation[],
  law: string,
  expected: unknown,
): Verdict => differs("result", law, observedAt(observations, "result"), expected) ?? pass;

const unwrapOrigin = (
  value: Option.Option<{ readonly owner: string; readonly name: string }>,
): { readonly owner: string; readonly name: string } | "none" =>
  Option.getOrElse(value, () => "none");

oracleProperty({
  id: "msch.repository-origin.remote-url-forms",
  owns: ["src/repository-origin/repository-origin.ts#originOf"],
  law: {
    statement:
      "originOf extracts { owner, name } consistently across HTTPS, HTTPS+.git, SSH, and local proxy remote URLs, and returns Option.none when no owner segment exists.",
    authority: AUTHORITY,
    limits: "Evaluated over generated owner/name pairs across all four remote URL forms.",
  },
  histories: {
    arbitrary: record({
      owner: constantFrom(...OWNERS),
      name: constantFrom(...REPOS),
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => {
    const expected = { owner: plan.owner, name: plan.name };
    return {
      https: expected,
      httpsGit: expected,
      ssh: expected,
      proxy: expected,
      bare: "none",
    };
  },
  driver: (plan, observe) => {
    observe("result", {
      https: unwrapOrigin(originOf(`https://github.com/${plan.owner}/${plan.name}`)),
      httpsGit: unwrapOrigin(originOf(`https://github.com/${plan.owner}/${plan.name}.git`)),
      ssh: unwrapOrigin(originOf(`git@github.com:${plan.owner}/${plan.name}.git`)),
      proxy: unwrapOrigin(originOf(`http://proxy@127.0.0.1:8080/git/${plan.owner}/${plan.name}`)),
      bare: unwrapOrigin(originOf(plan.name)),
    });
  },
  check: (_plan, observations, expected) =>
    checkResult(observations, "remote URL origin parsing", expected),
});
