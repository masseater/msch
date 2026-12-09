import { Array as Arr, Record as Rec, Schema, String as Str, pipe } from "effect";
import type { Rule } from "vite-plus/lint/plugins";

import type { StringLiteral } from "./video-script-ast.ts";
import { Texts, optionsWith, propertiesOf, quotedOf, saidOf } from "./video-script-ast.ts";

/** @hime5 msch.video-say.fix-message-id */
const FIX = "fix";

/** @hime5 msch.video-say.banned-message-id */
const BANNED = "banned";

/** @hime5 msch.video-say.emphasis-message-id */
const EMPHASIS = "emphasis";

/** @hime5 msch.video-say.messages */
const MESSAGES = {
  [FIX]:
    "「{{say}}」は日本語と英数字の間に空白があるか、決まった言葉を言い換えている。「{{fixed}}」と書く",
  [BANNED]: "「{{say}}」に「{{word}}」がある。{{instead}}",
  [EMPHASIS]: "「{{say}}」の太字（**）が{{count}}か所ある。{{max}}か所までにする",
} as const;

/** @hime5 msch.video-say.japanese-characters */
const JAPANESE = String.raw`[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー々、。！？」』）]`;

/** @hime5 msch.video-say.latin-characters */
const LATIN = "[A-Za-z0-9]";

/** @hime5 msch.video-say.space-run */
const SPACE = "[ 　]+";

/** @hime5 msch.video-say.space-after-japanese */
const AFTER_JAPANESE = new RegExp(`(?<head>${JAPANESE}[*}]*)${SPACE}(?<tail>[*{]*${LATIN})`, "gu");

/** @hime5 msch.video-say.space-before-japanese */
const BEFORE_JAPANESE = new RegExp(`(?<head>${LATIN}[*}]*)${SPACE}(?<tail>[*{]*${JAPANESE})`, "gu");

/** @hime5 msch.video-say.joined-replacement */
const KEPT = "$<head>$<tail>";

/** @hime5 msch.video-say.outside-ruby */
const OUTSIDE_RUBY = String.raw`(?![^{]*\})`;

/** @hime5 msch.video-say.bold-span */
const EMPHASIZED = /\*\*[^*]+\*\*/gu;

/** @hime5 msch.video-say.regex-special-characters */
const SPECIAL = /[.*+?^${}()|[\]\\]/gu;

/** @hime5 msch.video-say.escaped-replacement */
const ESCAPED = String.raw`\$&`;

/** @hime5 msch.video-say.default-max-emphasis */
const DEFAULT_MAX = 1;

/** @hime5 msch.video-say.options-schema */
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

/** @hime5 msch.video-say.rule */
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
