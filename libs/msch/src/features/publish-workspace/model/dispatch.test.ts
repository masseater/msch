import type { VersionedPackageJson } from "@r_masseater/node-repo/kestrion";
import { expect, it } from "vite-plus/test";

import type { FinishedRun } from "./dispatch.ts";
import { onlyUnacquired, stepsOf } from "./dispatch.ts";

/** Builds a package manifest at version 1.0.0 with the given dependencies for a publish fixture. */
const workspace = (
  name: string,
  dependencies: Readonly<Record<string, string>>,
): VersionedPackageJson => ({
  name,
  version: "1.0.0",
  dependencies,
});

it("waits only for due dependencies whose new version goes to npm", () => {
  const steps = stepsOf([
    {
      directory: "libs/msch",
      manifest: workspace("@r_masseater/msch", {
        "@r_masseater/fu4": "workspace:*",
        "@r_masseater/wism": "workspace:*",
        effect: "4.2.0",
      }),
      npm: true,
    },
    { directory: "libs/fu4", manifest: workspace("@r_masseater/fu4", {}), npm: true },
    { directory: "libs/wism", manifest: workspace("@r_masseater/wism", {}), npm: false },
  ]);

  expect(steps).toStrictEqual([
    { directory: "libs/msch", needs: ["libs/fu4"] },
    { directory: "libs/fu4", needs: [] },
    { directory: "libs/wism", needs: [] },
  ]);
});

/**
 * Runner id GitHub gives a job that was never picked up by a runner.
 * @hime5 msch.test.dispatch.no-runner
 */
const NO_RUNNER = 0;

/**
 * Runner id of a job that did start on a runner.
 * @hime5 msch.test.dispatch.runner
 */
const RUNNER = 7;

/** Builds a finished job with its conclusion and the runner it ran on. */
const job = (conclusion: string, runner: number): FinishedRun["jobs"][number] => ({
  conclusion,
  runner_id: runner,
});

it("re-runs a failed run whose only cancelled jobs never got a runner", () => {
  expect(
    onlyUnacquired({
      conclusion: "failure",
      jobs: [job("success", RUNNER), job("cancelled", NO_RUNNER), job("skipped", NO_RUNNER)],
    }),
  ).toBe(true);
});

it("leaves a run alone when a job failed, a started job was cancelled, or the whole run was cancelled", () => {
  expect(
    onlyUnacquired({
      conclusion: "failure",
      jobs: [job("failure", RUNNER), job("cancelled", NO_RUNNER)],
    }),
  ).toBe(false);
  expect(onlyUnacquired({ conclusion: "failure", jobs: [job("cancelled", RUNNER)] })).toBe(false);
  expect(onlyUnacquired({ conclusion: "cancelled", jobs: [job("cancelled", NO_RUNNER)] })).toBe(
    false,
  );
  expect(onlyUnacquired({ conclusion: "failure", jobs: [job("success", RUNNER)] })).toBe(false);
});
