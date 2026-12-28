import { differs, oracleProperty, pass } from "@tanstack/oracles";
import { Array as Arr, pipe } from "effect";
import { constantFrom, record } from "fast-check";

import type { Dependency } from "./declared-dependencies.ts";
import { checkDependencies } from "./dependency-rules.ts";
import { withRemotionVideos } from "./remotion-videos.ts";

/** @hime5 msch.test.remotion-videos.runs */
const RUNS = 100;

/** @hime5 msch.test.remotion-videos.fixed-seed */
const FIXED_SEED = 1;

/** @hime5 msch.test.remotion-videos.video */
const VIDEO = "apps/video/package.json";

/** @hime5 msch.test.remotion-videos.exempted */
const EXEMPTED: readonly string[] = ["react", "react-dom", "@tailwindcss/vite"];

/** @hime5 msch.test.remotion-videos.renderers */
const RENDERERS: readonly string[] = ["remotion", "@remotion/cli"];

const dependencyOf = (manifest: string, name: string): Dependency => ({
  manifest,
  field: "dependencies",
  name,
  specifier: "1.0.0",
});

oracleProperty({
  id: "msch.remotion-videos.exempts-only-video-workspaces",
  owns: ["src/check-dependencies/remotion-videos.ts#withRemotionVideos"],
  law: {
    statement:
      "A workspace that depends on remotion may depend on React and Tailwind CSS, and every other workspace and every other banned package stays banned.",
    authority: "libs/msch/AGENTS.md",
    limits: "Evaluated on one renderer and one banned package across root and nested workspaces.",
  },
  histories: {
    arbitrary: record({
      renderer: constantFrom("remotion", "@remotion/cli", "effect", "not-remotion"),
      manifest: constantFrom(VIDEO, "package.json", "apps/web/package.json"),
      name: constantFrom("react", "react-dom", "@tailwindcss/vite", "elysia"),
    }),
    runs: RUNS,
    fixedSeeds: [FIXED_SEED],
  },
  model: ({ renderer, manifest, name }) => {
    if (manifest === VIDEO && Arr.contains(RENDERERS, renderer) && Arr.contains(EXEMPTED, name)) {
      return [];
    }
    return [manifest];
  },
  driver: ({ renderer, manifest, name }, observe) => {
    const dependencies = [dependencyOf(VIDEO, renderer), dependencyOf(manifest, name)];
    const rules = withRemotionVideos(
      { banned: { "Effect UI": ["react", "react-dom", "@tailwindcss/*", "elysia"] } },
      dependencies,
    );
    observe(
      "banned",
      pipe(
        checkDependencies(rules, dependencies),
        Arr.map(({ file }) => file),
      ),
    );
  },
  check: (_plan, observations, expected) =>
    differs(
      "banned",
      "React only in Remotion videos",
      pipe(
        observations,
        Arr.map(({ value }) => value),
      ),
      [expected],
    ) ?? pass,
});
