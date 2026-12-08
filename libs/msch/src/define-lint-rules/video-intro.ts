import { Array as Arr, Option, String as Str, pipe } from "effect";
import type { Context } from "vite-plus/lint/plugins";

import type { VideoIntro } from "#/config/index.ts";

import type { ObjectExpression, StringLiteral } from "./video-script-ast.ts";
import {
  SAY,
  cutsOf,
  isStringLiteral,
  propertyOf,
  quotedOf,
  removedRange,
  stringsOf,
} from "./video-script-ast.ts";
import { checkValues } from "./video-values.ts";

/** @hime5 msch.video-intro.intro-rule */
export type IntroRule = VideoIntro;

/** @hime5 msch.video-intro.intro-check */
export interface IntroCheck {
  readonly context: Context;
  readonly script: ObjectExpression;
  readonly name: string;
  readonly rule: IntroRule;
}

/** @hime5 msch.video-intro.id-key */
const ID = "id";

/** @hime5 msch.video-intro.at-key */
const AT = "at";

/** @hime5 msch.video-intro.intro-id */
const INTRO = "intro";

/** @hime5 msch.video-intro.part-separator */
const PART = "|";

/** @hime5 msch.video-intro.next */
const NEXT = 1;

const isIntro = (cut: ObjectExpression): boolean =>
  pipe(
    propertyOf(ID)(cut),
    Option.exists(({ value }) => isStringLiteral(value) && value.value === INTRO),
  );

const partedLines = (cut: ObjectExpression): readonly StringLiteral[] =>
  pipe(
    propertyOf(SAY)(cut),
    Option.map(({ value }) => stringsOf(value)),
    Option.getOrElse((): readonly StringLiteral[] => []),
    Arr.filter(({ value }) => Str.includes(PART)(value)),
  );

const checkBeats = ({ context, name }: IntroCheck, cut: ObjectExpression): void => {
  if (Option.isNone(propertyOf(AT)(cut)) || Arr.isReadonlyArrayEmpty(partedLines(cut))) {
    context.report({ node: cut, messageId: "beats", data: { series: name } });
  }
};

const checkPlain = ({ context, name }: IntroCheck, cut: ObjectExpression): void => {
  const data = { series: name };
  for (const property of Option.toArray(propertyOf(AT)(cut))) {
    context.report({
      node: property,
      messageId: "plainBeats",
      data,
      fix: (fixer) => fixer.removeRange(removedRange({ object: cut, property })),
    });
  }
  for (const line of partedLines(cut)) {
    context.report({
      node: line,
      messageId: "plainParts",
      data,
      fix: (fixer) =>
        fixer.replaceText(line, quotedOf(Str.replaceAll(PART, Str.empty)(line.value))),
    });
  }
};

export const checkIntro = (check: IntroCheck): void => {
  const { context, script, name, rule } = check;
  const intro = Arr.findFirst(cutsOf({ context, script }), isIntro);
  if (Option.isNone(intro)) {
    context.report({ node: script, messageId: "noIntro", data: { series: name } });
    return;
  }
  if (rule === "beats") {
    checkBeats(check, intro.value);
    return;
  }
  checkPlain(check, intro.value);
};

/** @hime5 msch.video-intro.after-intro-check */
export interface AfterIntroCheck {
  readonly context: Context;
  readonly script: ObjectExpression;
  readonly name: string;
  readonly values: Readonly<Record<string, string>>;
}

export const checkIntroValues = ({ context, script, name, values }: AfterIntroCheck): void => {
  for (const cut of Option.toArray(Arr.findFirst(cutsOf({ context, script }), isIntro))) {
    checkValues({ context, object: cut, values, name, before: Option.none() });
  }
};

export const checkAfterIntro = ({ context, script, name, values }: AfterIntroCheck): void => {
  const cuts = cutsOf({ context, script });
  const next = pipe(
    Arr.findFirstIndex(cuts, isIntro),
    Option.flatMap((index) => Arr.get(cuts, index + NEXT)),
  );
  for (const cut of Option.toArray(next)) {
    checkValues({ context, object: cut, values, name, before: Option.none() });
  }
};
