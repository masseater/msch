import { describe, expect, it } from "vite-plus/test";

import { textOfLine } from "./verdict.ts";

const TEXT = "# Title\n\nFirst rule.\nSecond rule: keep it.\n";
const FOURTH_LINE = 4;
const FAR_LINE = 99;

describe("textOfLine", () => {
  it("returns the text of a one-based line", () => {
    expect(textOfLine({ text: TEXT, line: FOURTH_LINE })).toBe("Second rule: keep it.");
    expect(textOfLine({ text: TEXT, line: FAR_LINE })).toBe("");
  });
});
