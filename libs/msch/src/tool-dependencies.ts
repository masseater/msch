import type { UserConfig } from "vite-plus";

/** @hime5 msch.tool-dependencies.dependencies */
export const TOOL_DEPENDENCIES: NonNullable<UserConfig["dependencies"]> = {
  "open-telemetry/opentelemetry-collector-releases": { version: "0.167.0", bin: ["otelcol"] },
  "open-telemetry/weaver": { version: "0.29.0" },
};
