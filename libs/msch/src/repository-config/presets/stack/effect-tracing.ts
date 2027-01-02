import { definePreset } from "@r_masseater/vpa-presets";

import { jsPlugin } from "#/repository-config/presets/lint-plugins.ts";

/** @hime5 msch.presets.effect-tracing */
export const effectTracing = definePreset({
  reason: "計装は Effect のトレーシングだけで扱い、送った物を手元で確かめる",
  parts: {
    lint: () => ({
      jsPlugins: [jsPlugin("msch-lint")],
      overrides: [
        {
          files: ["**/*.server.{ts,tsx}"],
          excludeFiles: ["**/*.test.{ts,tsx}"],
          rules: { "msch-lint/traced-effect-run": "error" },
        },
      ],
    }),
    dependencies: {
      "open-telemetry/opentelemetry-collector-releases": { version: "0.167.0", bin: ["otelcol"] },
      "open-telemetry/weaver": { version: "0.30.0" },
    },
  },
});
