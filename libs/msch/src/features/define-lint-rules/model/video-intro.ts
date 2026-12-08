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

/** How a series wants its intro cut written, timed to beats or plain. */
export type IntroRule = VideoIntro;

/** Script, series name and intro style that the intro check works on. */
export interface IntroCheck {
  readonly context: Context;
  readonly script: ObjectExpression;
  readonly name: string;
  readonly rule: IntroRule;
}

/**
 * Key holding a cut's identifier.
 * @hime5 msch.video-intro.id-key
 */
const ID = "id";

/**
 * Key holding the beat timings of a cut.
 * @hime5 msch.video-intro.at-key
 */
const AT = "at";

/**
 * Identifier that marks the intro cut.
 * @hime5 msch.video-intro.intro-id
 */
const INTRO = "intro";

/**
 * Separator that splits a narration line into parts timed to beats.
 * @hime5 msch.video-intro.part-separator
 */
const PART = "|";

/**
 * Step from the intro cut to the cut that follows it.
 * @hime5 msch.video-intro.next
 */
const NEXT = 1;

/** Tells whether a cut is the intro cut. */
const isIntro = (cut: ObjectExpression): boolean =>
  pipe(
    propertyOf(ID)(cut),
    Option.exists(({ value }) => isStringLiteral(value) && value.value === INTRO),
  );

/** Lists the narration lines of a cut that are split into beat-timed parts. */
const partedLines = (cut: ObjectExpression): readonly StringLiteral[] =>
  pipe(
    propertyOf(SAY)(cut),
    Option.map(({ value }) => stringsOf(value)),
    Option.getOrElse((): readonly StringLiteral[] => []),
    Arr.filter(({ value }) => Str.includes(PART)(value)),
  );

/**
 * Reports an intro cut that lacks beat timings or beat-split narration when the series times its
 * intro to beats.
 */
const checkBeats = ({ context, name }: IntroCheck, cut: ObjectExpression): void => {
  if (Option.isNone(propertyOf(AT)(cut)) || Arr.isReadonlyArrayEmpty(partedLines(cut))) {
    context.report({ node: cut, messageId: "beats", data: { series: name } });
  }
};

/**
 * Reports beat timings and beat separators in an intro cut when the series wants it plain, with
 * fixes that remove them.
 */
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

/** Checks that a script has an intro cut written in the style its series asks for. */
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

/** Script, series name and required entries for checks on the intro cut or the cut after it. */
export interface AfterIntroCheck {
  readonly context: Context;
  readonly script: ObjectExpression;
  readonly name: string;
  readonly values: Readonly<Record<string, string>>;
}

/** Checks that the intro cut holds the entries its series requires. */
export const checkIntroValues = ({ context, script, name, values }: AfterIntroCheck): void => {
  for (const cut of Option.toArray(Arr.findFirst(cutsOf({ context, script }), isIntro))) {
    checkValues({ context, object: cut, values, name, before: Option.none() });
  }
};

/** Checks that the cut following the intro holds the entries its series requires. */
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
