import { definePreset } from "@r_masseater/vpa-presets";

/** @hime5 msch.repository-presets.rust-linker */
export const rustLinker = definePreset({
  reason: "Linux では Rust を mold でリンクする",
  parts: {
    dependencies: {
      "rui314/mold": {
        version: "3.1.0",
        bin: ["ld.mold"],
        assets: {
          "linux-x64": "mold-{version}-x86_64-linux.tar.gz",
          "linux-arm64": "mold-{version}-aarch64-linux.tar.gz",
        },
      },
    },
  },
});
