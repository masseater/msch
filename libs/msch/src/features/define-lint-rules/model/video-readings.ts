import { Array as Arr, Option, String as Str, pipe } from "effect";
import type { Rule } from "vite-plus/lint/plugins";

import type { ObjectExpression, StringLiteral } from "./video-script-ast.ts";
import { asObject, keyOf, propertiesOf, saidOf } from "./video-script-ast.ts";

/**
 * Message id for a Latin word with no reading given.
 * @hime5 msch.video-readings.unread-message-id
 */
const UNREAD = "unread";

/**
 * Japanese report text warning that the speech engine may spell out a Latin word letter by letter.
 * @hime5 msch.video-readings.messages
 */
const MESSAGES = {
  [UNREAD]:
    "英字の語「{{word}}」の読みが readings にない。VOICEVOX は英字を1文字ずつ読むことがある",
} as const;

/**
 * Script property that lists the pronunciations of Latin words.
 * @hime5 msch.video-readings.readings-key
 */
const READINGS = "readings";

/**
 * Finds ruby readings in braces, which already give a pronunciation and are skipped.
 * @hime5 msch.video-readings.ruby
 */
const RUBY = /\{[^}]*\}/gu;

/**
 * Finds a Latin word, including digits and symbols such as plus, hash, dot and hyphen inside it.
 * @hime5 msch.video-readings.latin-word
 */
const WORD = /[A-Za-z][A-Za-z0-9+#.-]*/gu;

/**
 * Tells whether a word is covered by a registered reading, either containing or contained in one.
 */
const isRead =
  (keys: readonly string[]) =>
  (word: string): boolean =>
    pipe(
      keys,
      Arr.some((key) => Str.includes(key)(word) || Str.includes(word)(key)),
    );

/** Lists the distinct Latin words of a line outside its ruby readings. */
const wordsOf = (say: string): readonly string[] =>
  pipe(
    Str.replaceAll(RUBY, Str.empty)(say),
    Str.matchAll(WORD),
    Arr.fromIterable,
    Arr.map(([word]) => word),
    Arr.dedupe,
  );

/** Lists the property names of an object literal. */
const keysOf = ({ properties }: ObjectExpression): readonly string[] =>
  pipe(
    properties,
    Arr.flatMap((property) => Option.toArray(keyOf(property))),
  );

/**
 * Lint rule that reports Latin words in spoken lines that have no registered pronunciation, so
 * VOICEVOX does not read them letter by letter.
 * @hime5 msch.video-readings.rule
 */
export const videoReadings: Rule = {
  meta: { type: "problem", messages: MESSAGES },
  create: (context) => {
    const keys: string[] = [];
    const said: StringLiteral[] = [];
    return {
      ObjectExpression: (object): void => {
        for (const node of propertiesOf(object)) {
          said.push(...saidOf(node));
          if (Option.contains(keyOf(node), READINGS)) {
            keys.push(...pipe(asObject(node.value), Option.toArray, Arr.flatMap(keysOf)));
          }
        }
      },
      "Program:exit": (): void => {
        for (const literal of said) {
          for (const word of pipe(
            wordsOf(literal.value),
            Arr.filter((candidate) => !isRead(keys)(candidate)),
          )) {
            context.report({ node: literal, messageId: UNREAD, data: { word } });
          }
        }
      },
    };
  },
};
