import { layer as nodeServicesLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { Effect, FileSystem } from "effect";
import { expect } from "vite-plus/test";

import { KUROMOJIN, requireWithLinderaKuromojin } from "./kuromojin.config.ts";

layer(nodeServicesLayer)("kuromojin resolver", (it) => {
  it.effect(
    "textlint rules that require kuromojin get the Lindera tokenizer of textlint-rule-preset-ja",
    () =>
      Effect.gen(function* checkKuromojin() {
        const fs = yield* FileSystem.FileSystem;
        const required = requireWithLinderaKuromojin(import.meta.url);
        const resolved = required.resolve(KUROMOJIN);

        const exists = yield* fs.exists(resolved);

        expect(resolved).toContain("textlint-rule-preset-ja");
        expect(exists).toBe(true);
      }),
  );

  it.effect("a rule kept where no node_modules holds the preset gets the same tokenizer", () =>
    Effect.gen(function* checkRuleElsewhere() {
      const fs = yield* FileSystem.FileSystem;
      const directory = yield* fs.makeTempDirectoryScoped({ prefix: "msch-kuromojin-" });
      const rule = `${directory}/rule.cjs`;
      yield* fs.writeFileString(rule, 'module.exports = require.resolve("kuromojin");\n');
      const required = requireWithLinderaKuromojin(import.meta.url);

      expect(required(rule)).toBe(required.resolve(KUROMOJIN));
    }),
  );
});
