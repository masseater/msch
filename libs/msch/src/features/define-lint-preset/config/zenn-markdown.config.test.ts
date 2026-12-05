import { TextlintKernel } from "@textlint/kernel";
import type { TextlintRuleModule } from "@textlint/types";
import { Array as Arr, Effect, pipe } from "effect";
import { describe, expect, test } from "vite-plus/test";

import { zennMarkdown } from "./zenn-markdown.config.ts";

const ARTICLE = "article.md";

const everySentence: TextlintRuleModule = (context) => ({
  [context.Syntax.Str](node): void {
    context.report(node, new context.RuleError(context.getSource(node)));
  },
});

const reportedIn = (text: string): Effect.Effect<readonly string[]> =>
  Effect.promise(() =>
    new TextlintKernel().lintText(text, {
      ext: ".md",
      filePath: ARTICLE,
      plugins: [{ pluginId: "zenn-markdown", plugin: zennMarkdown }],
      rules: [{ ruleId: "every-sentence", rule: everySentence }],
    }),
  ).pipe(
    Effect.map(({ messages }) =>
      pipe(
        messages,
        Arr.map(({ message }) => message),
      ),
    ),
  );

const expectReported = (text: string, expected: readonly string[]): Promise<void> =>
  Effect.runPromise(
    Effect.gen(function* expectReportedIn() {
      const reported = yield* reportedIn(text);

      expect(reported).toStrictEqual(expected);
    }),
  );

describe("zenn-markdown", () => {
  test("reads the lines inside a Zenn container without its fences", () =>
    expectReported(":::message alert\n本文です。\n:::\n", ["本文です。"]));

  test("keeps the place of a message after a container", () =>
    expectReported(":::details 英語\n> quoted\n:::\n\n次の段落です。\n", [
      "quoted",
      "次の段落です。",
    ]));

  test("reads an image with a Zenn size as an image, not as prose", () =>
    expectReported("![図](/images/a.png =300x)\n\n本文です。\n", ["本文です。"]));

  test("leaves Markdown without containers as it is", () =>
    expectReported("見出しのない本文です。\n", ["見出しのない本文です。"]));
});
