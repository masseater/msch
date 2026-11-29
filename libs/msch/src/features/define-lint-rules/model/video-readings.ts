import { Array as Arr, Option, String as Str, pipe } from "effect";
import type { Rule } from "vite-plus/lint/plugins";

import type { ObjectExpression, StringLiteral } from "./video-script-ast.ts";
import { asObject, keyOf, propertiesOf, saidOf } from "./video-script-ast.ts";

const UNREAD = "unread";
const MESSAGES = {
  [UNREAD]:
    "英字の語「{{word}}」の読みが readings にない。VOICEVOX は英字を1文字ずつ読むことがある",
} as const;

const READINGS = "readings";
const RUBY = /\{[^}]*\}/gu;
const WORD = /[A-Za-z][A-Za-z0-9+#.-]*/gu;

const isRead =
  (keys: readonly string[]) =>
  (word: string): boolean =>
    pipe(
      keys,
      Arr.some((key) => Str.includes(key)(word) || Str.includes(word)(key)),
    );

const wordsOf = (say: string): readonly string[] =>
  pipe(
    Str.replaceAll(RUBY, Str.empty)(say),
    Str.matchAll(WORD),
    Arr.fromIterable,
    Arr.map(([word]) => word),
    Arr.dedupe,
  );

const keysOf = ({ properties }: ObjectExpression): readonly string[] =>
  pipe(
    properties,
    Arr.flatMap((property) => Option.toArray(keyOf(property))),
  );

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
