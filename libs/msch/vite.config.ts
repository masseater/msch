import { library } from "@r_masseater/msch/library";
import { LOCKED } from "@r_masseater/msch/locked-inputs";
import { otlp } from "@r_masseater/workers-otel/vitest-otlp";
import { defineConfig } from "vite-plus";

import { ignoredDirectories } from "./src/ignored-directories.ts";

/** @hime5 msch.vite-config.inputs */
const inputs = [...LOCKED.input, ...(await ignoredDirectories(`${import.meta.dirname}/../..`))];

export default defineConfig({
  msch: {
    oracles: true,
    fallow: {
      dynamicallyLoaded: ["src/check-concepts/record-concepts.ts"],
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
    entry: { "check-concepts/record-concepts": "./src/check-concepts/record-concepts.ts" },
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
        command: "vp test run",
        dependsOn: [
          { task: "native", from: "dependencies" },
          { task: "native", from: "devDependencies" },
        ],
        cache: { input: inputs },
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
