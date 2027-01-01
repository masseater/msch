import { ignoredDirectories } from "@r_masseater/msch-workspace/ignored-directories";
import { library } from "@r_masseater/msch/library";
import { lockedCache } from "@r_masseater/msch/locked-inputs";
import { otlp } from "@r_masseater/workers-otel/vitest-otlp";
import { Array as Arr } from "effect";
import { defineConfig } from "vite-plus";

/** @hime5 msch.vite-config.inputs */
const inputs = [
  ...lockedCache().input,
  ...(await ignoredDirectories(`${import.meta.dirname}/../..`)),
];

/** @hime5 msch.vite-config.cached-run-tests */
const CACHED_RUN_TESTS = [
  "src/repository-tasks/cached-tasks.boundary.test.ts",
  "src/verify-workspace/verify-locked-cache.boundary.test.ts",
  "src/workspace-manifests/raised-version.boundary.test.ts",
];

export default defineConfig({
  msch: {
    oracles: true,
    publish: { installSize: "380 MB", anyOwner: true },
  },
  plugins: [otlp()],
  resolve: {
    dedupe: ["vitest"],
  },
  pack: await library({
    directory: import.meta.dirname,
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
        command: `vp test run --exclude ${Arr.join(CACHED_RUN_TESTS, " --exclude ")}`,
        dependsOn: [
          "test:cached-runs",
          { task: "native", from: "dependencies" },
          { task: "native", from: "devDependencies" },
        ],
        cache: { input: inputs },
      },
      "test:cached-runs": {
        command: `vp test run ${Arr.join(CACHED_RUN_TESTS, " ")}`,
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
