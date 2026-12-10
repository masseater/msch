import { expect, test } from "vite-plus/test";

import { KUROMOJIN, requireWithLinderaKuromojin } from "./kuromojin.config.ts";

test("textlint rules that require kuromojin get the Lindera tokenizer of textlint-rule-preset-ja", () => {
  const required = requireWithLinderaKuromojin(import.meta.url);

  expect(required.resolve(KUROMOJIN)).toContain("textlint-rule-preset-ja");
});
