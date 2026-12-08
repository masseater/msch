import { describe, expect, it } from "vite-plus/test";

import { textOfLine } from "./verdict.ts";

/** @hime5 msch.test.verdict.text */
const TEXT = "# Title\n\nFirst rule.\nSecond rule: keep it.\n";

/** @hime5 msch.test.verdict.fourth-line */
const FOURTH_LINE = 4;

/** @hime5 msch.test.verdict.far-line */
const FAR_LINE = 99;

describe("textOfLine", () => {
  it("returns the text of a one-based line", () => {
    expect(textOfLine({ text: TEXT, line: FOURTH_LINE })).toBe("Second rule: keep it.");
    expect(textOfLine({ text: TEXT, line: FAR_LINE })).toBe("");
  });
});
