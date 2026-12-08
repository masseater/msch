import { Option } from "effect";
import { describe, expect, it } from "vite-plus/test";

import { lineOfQuote } from "./quote-line.ts";

/** @hime5 msch.test.quote-line.text A short Markdown document with a heading and two rules on separate lines, searched for quotes. */
const TEXT = "# Title\n\nFirst rule.\nSecond rule: keep it.\n";

/** @hime5 msch.test.quote-line.first-line Line of the heading in the sample document. */
const FIRST_LINE = 1;

/** @hime5 msch.test.quote-line.third-line Line where the first rule starts, expected for a quote that spans two lines. */
const THIRD_LINE = 3;

/** @hime5 msch.test.quote-line.fourth-line Line of the second rule in the sample document. */
const FOURTH_LINE = 4;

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
