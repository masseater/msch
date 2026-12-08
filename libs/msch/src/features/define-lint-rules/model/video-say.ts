import { Array as Arr, Record as Rec, Schema, String as Str, pipe } from "effect";
import type { Rule } from "vite-plus/lint/plugins";

import type { StringLiteral } from "./video-script-ast.ts";
import { Texts, optionsWith, propertiesOf, quotedOf, saidOf } from "./video-script-ast.ts";

/** @hime5 msch.video-say.fix-message-id Message id for a spoken line that needs spacing or wording rewritten. */
const FIX = "fix";

/** @hime5 msch.video-say.banned-message-id Message id for a spoken line containing a forbidden word. */
const BANNED = "banned";

/** @hime5 msch.video-say.emphasis-message-id Message id for a spoken line with too many bold spans. */
const EMPHASIS = "emphasis";

/** @hime5 msch.video-say.messages Japanese report texts for the video line checks, keyed by message id. */
const MESSAGES = {
  [FIX]:
    "「{{say}}」は日本語と英数字の間に空白があるか、決まった言葉を言い換えている。「{{fixed}}」と書く",
  [BANNED]: "「{{say}}」に「{{word}}」がある。{{instead}}",
  [EMPHASIS]: "「{{say}}」の太字（**）が{{count}}か所ある。{{max}}か所までにする",
} as const;

/** @hime5 msch.video-say.japanese-characters Character class of Japanese script and punctuation that must not be separated from Latin text by a space. */
const JAPANESE = String.raw`[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー々、。！？」』）]`;

/** @hime5 msch.video-say.latin-characters Character class of ASCII letters and digits. */
const LATIN = "[A-Za-z0-9]";

/** @hime5 msch.video-say.space-run Run of half-width or full-width spaces to remove between scripts. */
const SPACE = "[ 　]+";

/** @hime5 msch.video-say.space-after-japanese Finds a space between Japanese text and following Latin text, allowing bold and ruby marks around it. */
const AFTER_JAPANESE = new RegExp(`(?<head>${JAPANESE}[*}]*)${SPACE}(?<tail>[*{]*${LATIN})`, "gu");

/** @hime5 msch.video-say.space-before-japanese Finds a space between Latin text and following Japanese text, allowing bold and ruby marks around it. */
const BEFORE_JAPANESE = new RegExp(`(?<head>${LATIN}[*}]*)${SPACE}(?<tail>[*{]*${JAPANESE})`, "gu");

/** @hime5 msch.video-say.joined-replacement Replacement that joins both captured sides and drops the space between them. */
const KEPT = "$<head>$<tail>";

/** @hime5 msch.video-say.outside-ruby Lookahead that rejects a match inside a ruby reading in braces, so readings are not rewritten. */
const OUTSIDE_RUBY = String.raw`(?![^{]*\})`;

/** @hime5 msch.video-say.bold-span Finds each bold span marked with double asterisks. */
const EMPHASIZED = /\*\*[^*]+\*\*/gu;

/** @hime5 msch.video-say.regex-special-characters Characters that carry meaning in a regular expression and must be escaped in a literal term. */
const SPECIAL = /[.*+?^${}()|[\]\\]/gu;

/** @hime5 msch.video-say.escaped-replacement Replacement that puts a backslash before a matched special character. */
const ESCAPED = String.raw`\$&`;

/** @hime5 msch.video-say.default-max-emphasis Bold spans a line may have when the options set no limit. */
const DEFAULT_MAX = 1;

const OptionsSchema = Schema.Struct({
  terms: Schema.optional(Texts),
  banned: Schema.optional(Texts),
  maxEmphasis: Schema.optional(Schema.Finite),
});

const optionsOf = optionsWith({ schema: OptionsSchema, fallback: {} });

const unspacedOf = (say: string): string =>
  pipe(say, Str.replaceAll(AFTER_JAPANESE, KEPT), Str.replaceAll(BEFORE_JAPANESE, KEPT));

const outsideRuby = (word: string): RegExp =>
  new RegExp(`${Str.replaceAll(SPECIAL, ESCAPED)(word)}${OUTSIDE_RUBY}`, "gu");

const termedOf =
  (terms: Readonly<Record<string, string>>) =>
  (say: string): string =>
    Arr.reduce(Rec.toEntries(terms), say, (text, [vague, precise]) =>
      Str.replaceAll(outsideRuby(vague), precise)(text),
    );

const emphasisCount = (say: string): number =>
  Arr.fromIterable(Str.matchAll(EMPHASIZED)(say)).length;

/** @hime5 msch.video-say.rule Lint rule for spoken lines of a video script: fixes spacing and terms, and reports banned words and excess bold. */
export const videoSay: Rule = {
  meta: {
    type: "suggestion",
    fixable: "code",
    messages: MESSAGES,
    schema: [{ type: "object", additionalProperties: true }],
  },
  create: (context) => {
    const { terms = {}, banned = {}, maxEmphasis = DEFAULT_MAX } = optionsOf(context.options);
    const check = (literal: StringLiteral): void => {
      const say = literal.value;
      const fixed = termedOf(terms)(unspacedOf(say));
      if (fixed !== say) {
        context.report({
          node: literal,
          messageId: FIX,
          data: { say, fixed },
          fix: (fixer) => fixer.replaceText(literal, quotedOf(fixed)),
        });
      }
      for (const [word, instead] of Rec.toEntries(banned)) {
        if (Str.includes(word)(say)) {
          context.report({ node: literal, messageId: BANNED, data: { say, word, instead } });
        }
      }
      const count = emphasisCount(say);
      if (count > maxEmphasis) {
        context.report({
          node: literal,
          messageId: EMPHASIS,
          data: { say, count: String(count), max: String(maxEmphasis) },
        });
      }
    };
    return {
      ObjectExpression: (node): void => {
        for (const literal of pipe(propertiesOf(node), Arr.flatMap(saidOf))) {
          check(literal);
        }
      },
    };
  },
};
