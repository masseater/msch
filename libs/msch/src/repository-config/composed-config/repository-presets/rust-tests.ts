import { definePreset } from "@r_masseater/vpa-presets";

/** @hime5 msch.repository-presets.rust-tests */
export const rustTests = definePreset({
  reason: "Rust のテストは cargo-nextest で流す",
  parts: {
    dependencies: {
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
    },
  },
});
