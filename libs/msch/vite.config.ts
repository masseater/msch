import { library } from "@r_masseater/msch/library";
import { lockedCache } from "@r_masseater/msch/locked-inputs";
import { otlp } from "@r_masseater/workers-otel/vitest-otlp";
import { defineConfig } from "vite-plus";

import { ignoredDirectories } from "./src/ignored-directories.ts";

/** @hime5 msch.vite-config.inputs */
const inputs = [
  ...lockedCache().input,
  ...(await ignoredDirectories(`${import.meta.dirname}/../..`)),
];

/** @hime5 msch.vite-config.cached-run-tests */
const CACHED_RUN_TESTS = "src/cached-tasks.boundary.test.ts";

export default defineConfig({
  msch: {
    oracles: true,
    fallow: {
      ignoreDependencies: ["@r_masseater/oxlint-typed-rules-drizzle", "oxlint-plugin-eslint"],
    },
    publish: { installSize: "350 MB", anyOwner: true },
  },
  plugins: [otlp()],
  resolve: {
    dedupe: ["vitest"],
  },
  pack: await library({
    directory: import.meta.dirname,
    tsconfig: "tsconfig.build.json",
  }),
  test: {
    isolate: false,
    testTimeout: 30_000,
    server: {
      deps: {
        inline: ["@effect/vitest"],
      },
    },
  },
  run: {
    tasks: {
      test: {
        command: `vp test run --exclude ${CACHED_RUN_TESTS}`,
        dependsOn: [
          "test:cached-runs",
          { task: "native", from: "dependencies" },
          { task: "native", from: "devDependencies" },
        ],
        cache: { input: inputs },
      },
      "test:cached-runs": {
        command: `vp test run ${CACHED_RUN_TESTS}`,
        cache: false,
      },
      verify: { command: [], dependsOn: ["build"] },
      build: {
        command: "vp pack",
        dependsOn: [{ task: "build", from: "dependencies" }],
        cache: { input: inputs },
      },
    },
  },
});
