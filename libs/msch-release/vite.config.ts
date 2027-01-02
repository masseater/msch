import { lockedCache } from "@r_masseater/msch/locked-inputs";
import { otlp } from "@r_masseater/workers-otel/vitest-otlp";
import { defineConfig } from "vite-plus";

export default defineConfig({
  presets: {
    oracles: true,
  },
  plugins: [otlp()],
  resolve: {
    dedupe: ["vitest"],
  },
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
        cache: lockedCache(),
      },
    },
  },
});
