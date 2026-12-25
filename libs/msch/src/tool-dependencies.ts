import { Option } from "effect";
import type { UserConfig } from "vite-plus";

/** @hime5 msch.tool-dependencies.dependencies */
const TOOL_DEPENDENCIES: NonNullable<UserConfig["dependencies"]> = {
  "open-telemetry/opentelemetry-collector-releases": { version: "0.167.0", bin: ["otelcol"] },
  "open-telemetry/weaver": { version: "0.29.0" },
};

/** @hime5 msch.tool-dependencies.rust-dependencies */
const RUST_DEPENDENCIES: NonNullable<UserConfig["dependencies"]> = {
  "nextest-rs/nextest": {
    version: "0.9.154",
    base: "https://github.com/nextest-rs/nextest/releases/download/cargo-nextest-{version}",
    bin: ["cargo-nextest"],
    assets: {
      "linux-x64": "cargo-nextest-{version}-x86_64-unknown-linux-gnu.tar.gz",
      "linux-arm64": "cargo-nextest-{version}-aarch64-unknown-linux-gnu.tar.gz",
      "darwin-x64": "cargo-nextest-{version}-universal-apple-darwin.tar.gz",
      "darwin-arm64": "cargo-nextest-{version}-universal-apple-darwin.tar.gz",
      "win32-x64": "cargo-nextest-{version}-x86_64-pc-windows-msvc.tar.gz",
    },
  },
};

/** @internal */
export const dependenciesFor = (
  cargo: Option.Option<unknown>,
): NonNullable<UserConfig["dependencies"]> =>
  Option.match(cargo, {
    onNone: () => TOOL_DEPENDENCIES,
    onSome: () => ({ ...TOOL_DEPENDENCIES, ...RUST_DEPENDENCIES }),
  });
