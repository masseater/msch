import { otlp } from "@r_masseater/masseater-utils/vitest-otlp";
import { library } from "@r_masseater/msch/library";
import { LOCKED } from "@r_masseater/msch/locked-inputs";
import { ignoredDirectories } from "@r_masseater/msch/workspace-settings";
import { defineConfig } from "vite-plus";

const inputs = [...LOCKED.input, ...(await ignoredDirectories(`${import.meta.dirname}/../..`))];

export default defineConfig({
  msch: {
    fallow: { ignoreDependencies: ["oxlint-plugin-eslint"] },
    publish: { installSize: "350 MB", anyOwner: true },
  },
  plugins: [otlp()],
  resolve: {
    dedupe: ["vitest"],
  },
  pack: await library({ directory: import.meta.dirname }),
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
        dependsOn: [{ task: "native", from: ["dependencies", "devDependencies"] }],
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
