import { Array as Arr, Option, String as Str, pipe } from "effect";
import type { Context } from "vite-plus/lint/plugins";

import type { VideoIntro } from "#/shared/config/index.ts";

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

export type IntroRule = VideoIntro;

export interface IntroCheck {
  readonly context: Context;
  readonly script: ObjectExpression;
  readonly name: string;
  readonly rule: IntroRule;
}

/** @hime5 msch.video-intro.id-key Key holding a cut's identifier. */
const ID = "id";

/** @hime5 msch.video-intro.at-key Key holding the beat timings of a cut. */
const AT = "at";

/** @hime5 msch.video-intro.intro-id Identifier that marks the intro cut. */
const INTRO = "intro";

/** @hime5 msch.video-intro.part-separator Separator that splits a narration line into parts timed to beats. */
const PART = "|";

/** @hime5 msch.video-intro.next Step from the intro cut to the cut that follows it. */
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
