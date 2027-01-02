import { definePreset } from "@r_masseater/vpa-presets";

/** @hime5 msch.presets.effect-ui */
export const effectUi = definePreset({
  reason: "画面は Effect UI と plover で描き、Tailwind のクラスを書かない",
  parts: {
    lint: {
      plugins: ["react"],
      rules: { "react/only-export-components": ["error", { allowExportNames: ["Route"] }] },
    },
    fallow: {
      framework: [
        {
          name: "plover",
          enablers: ["@r_masseater/plover"],
          entryPointRole: "runtime",
          entryPoints: ["src/**/*.server.ts"],
          alwaysUsed: ["src/generated/plover.ts", "src/styles.css"],
        },
      ],
    },
  },
  except: { "vp-fmt": { fmt: { sortTailwindcss: false } } },
});
