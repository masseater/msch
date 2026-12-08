import { describe, expect, it } from "vite-plus/test";

import { textOfLine } from "./verdict.ts";

/** @hime5 msch.test.verdict.text Short document with a heading and two rule lines to read lines from. */
const TEXT = "# Title\n\nFirst rule.\nSecond rule: keep it.\n";

/** @hime5 msch.test.verdict.fourth-line One-based number of the document's second rule line. */
const FOURTH_LINE = 4;

/** @hime5 msch.test.verdict.far-line Line number past the end of the document. */
const FAR_LINE = 99;

describe("textOfLine", () => {
  it("returns the text of a one-based line", () => {
    expect(textOfLine({ text: TEXT, line: FOURTH_LINE })).toBe("Second rule: keep it.");
    expect(textOfLine({ text: TEXT, line: FAR_LINE })).toBe("");
  });
});
