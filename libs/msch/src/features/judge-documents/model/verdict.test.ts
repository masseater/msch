import { Option } from "effect";
import { describe, expect, it } from "vite-plus/test";

import { lineOfQuote, textOfLine } from "./verdict.ts";

const TEXT = "# Title\n\nFirst rule.\nSecond rule: keep it.\n";
const FIRST_LINE = 1;
const THIRD_LINE = 3;
const FOURTH_LINE = 4;
const FAR_LINE = 99;

describe("lineOfQuote", () => {
  it("finds the line where the quote starts", () => {
    expect(lineOfQuote({ text: TEXT, quote: "Second rule" })).toStrictEqual(
      Option.some(FOURTH_LINE),
    );
    expect(lineOfQuote({ text: TEXT, quote: "# Title" })).toStrictEqual(Option.some(FIRST_LINE));
  });

  it("uses the line of the first character when the quote spans lines", () => {
    expect(lineOfQuote({ text: TEXT, quote: "First rule.\nSecond" })).toStrictEqual(
      Option.some(THIRD_LINE),
    );
  });

  it("rejects a quote that is not in the text or is empty", () => {
    expect(lineOfQuote({ text: TEXT, quote: "Third rule" })).toStrictEqual(Option.none());
    expect(lineOfQuote({ text: TEXT, quote: "first rule." })).toStrictEqual(Option.none());
    expect(lineOfQuote({ text: TEXT, quote: "" })).toStrictEqual(Option.none());
  });
});

describe("textOfLine", () => {
  it("returns the text of a one-based line", () => {
    expect(textOfLine({ text: TEXT, line: FOURTH_LINE })).toBe("Second rule: keep it.");
    expect(textOfLine({ text: TEXT, line: FAR_LINE })).toBe("");
  });
});
