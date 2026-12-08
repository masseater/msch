import { Array as Arr, Option, Record as Rec, Schema, pipe } from "effect";
import type { Context, ESTree, Rule } from "vite-plus/lint/plugins";

import { VIDEO_INTROS } from "#/shared/config/index.ts";

import { checkAfterIntro, checkIntro, checkIntroValues } from "./video-intro.ts";
import type { ObjectExpression } from "./video-script-ast.ts";
import {
  CUTS,
  Texts,
  cutsOf,
  isStringLiteral,
  keyOf,
  optionsWith,
  propertiesOf,
  propertyOf,
  removedRange,
} from "./video-script-ast.ts";
import { checkValues, textOf } from "./video-values.ts";

/** @hime5 msch.video-series.messages Japanese report texts for the per-series video script checks, keyed by message id. */
const MESSAGES = {
  unknown: "series「{{series}}」の決まりがない。{{known}} のどれかにする",
  value: "{{series}} の {{key}} は {{expected}} にする",
  banned: "{{key}} を使わない。{{reason}}",
  voice: "{{series}} に出ない話者 {{voice}} が話している",
  opener: "{{series}} の最初の台詞は {{voice}} が言う",
  closer: "{{series}} の最後の台詞は {{voice}} が言う",
  noIntro: "{{series}} は最初のカットを intro にする",
  plainBeats: "{{series}} のイントロは音ハメしない。at を外す",
  plainParts: "{{series}} のイントロは句に分けず、1つの台詞で読む",
  beats: "{{series}} のイントロは「|」で句に分け、at で各句の頭を拍に置く",
} as const;

/** @hime5 msch.video-series.series-key Script property naming the series a video belongs to. */
const SERIES = "series";

/** @hime5 msch.video-series.voice-key Script or cut property naming the speaker. */
const VOICE = "voice";

const SeriesSchema = Schema.Struct({
  values: Schema.optional(Texts),
  voices: Schema.String.pipe(Schema.Array, Schema.optional),
  opener: Schema.optional(Schema.String),
  closer: Schema.optional(Schema.String),
  intro: Schema.optional(Schema.Literals(VIDEO_INTROS)),
  introValues: Schema.optional(Texts),
  afterIntro: Schema.optional(Texts),
});

type Series = typeof SeriesSchema.Type;

const OptionsSchema = Schema.Struct({
  series: Schema.Record(Schema.String, SeriesSchema),
  banned: Schema.optional(Texts),
});

type Options = typeof OptionsSchema.Type;

const optionsOf = optionsWith({ schema: OptionsSchema, fallback: { series: {} } });

interface Check {
  readonly context: Context;
  readonly script: ObjectExpression;
  readonly name: string;
  readonly series: Series;
}

const voiceOf = (context: Context, object: ObjectExpression): Option.Option<string> =>
  Option.map(propertyOf(VOICE)(object), ({ value }) => textOf(context)(value));

const speakerOf =
  ({ context, script }: Check) =>
  (cut: ObjectExpression): Option.Option<string> =>
    Option.orElse(voiceOf(context, cut), () => voiceOf(context, script));

const checkCast = (check: Check, cuts: readonly ObjectExpression[]): void => {
  const { context, name, series } = check;
  const voices = series.voices ?? [];
  if (Arr.isReadonlyArrayEmpty(voices)) {
    return;
  }
  for (const cut of cuts) {
    for (const voice of Option.toArray(speakerOf(check)(cut))) {
      if (!voices.includes(voice)) {
        context.report({ node: cut, messageId: "voice", data: { series: name, voice } });
      }
    }
  }
};

const checkEnds = (check: Check, cuts: readonly ObjectExpression[]): void => {
  const { context, name, series } = check;
  const ends = [
    ["opener", series.opener, Arr.head(cuts)],
    ["closer", series.closer, Arr.last(cuts)],
  ] as const;
  for (const [messageId, voice, cut] of ends) {
    for (const [expected, end] of Option.toArray(Option.all([Option.fromNullishOr(voice), cut]))) {
      if (!Option.contains(speakerOf(check)(end), expected)) {
        context.report({ node: end, messageId, data: { series: name, voice: expected } });
      }
    }
  }
};

const checkVoices = (check: Check): void => {
  const cuts = cutsOf({ context: check.context, script: check.script });
  checkCast(check, cuts);
  checkEnds(check, cuts);
};

const checkBanned = (
  context: Context,
  {
    object,
    banned,
  }: Readonly<{ object: ObjectExpression; banned: Readonly<Record<string, string>> }>,
): void => {
  for (const property of propertiesOf(object)) {
    for (const reason of keyOf(property).pipe(
      Option.flatMap((key) => Rec.get(banned, key)),
      Option.toArray,
    )) {
      context.report({
        node: property,
        messageId: "banned",
        data: { key: textOf(context)(property.key), reason },
        fix: (fixer) => fixer.removeRange(removedRange({ object, property })),
      });
    }
  }
};

const seriesNameOf = (script: ObjectExpression): Option.Option<ESTree.StringLiteral> =>
  pipe(
    propertyOf(SERIES)(script),
    Option.map(({ value }) => value),
    Option.filter(isStringLiteral),
  );

const checkSeries = (check: Check): void => {
  const { context, script, name, series } = check;
  checkValues({
    context,
    object: script,
    values: series.values ?? {},
    name,
    before: propertyOf(CUTS)(script),
  });
  checkIntroValues({ context, script, name, values: series.introValues ?? {} });
  checkAfterIntro({ context, script, name, values: series.afterIntro ?? {} });
  checkVoices(check);
  for (const rule of Option.toArray(Option.fromNullishOr(check.series.intro))) {
    checkIntro({ context: check.context, script: check.script, name: check.name, rule });
  }
};

const checkScript = (
  context: Context,
  { script, options }: Readonly<{ script: ObjectExpression; options: Options }>,
): void => {
  for (const literal of Option.toArray(seriesNameOf(script))) {
    const name = literal.value;
    const series = Rec.get(options.series, name);
    if (Option.isNone(series)) {
      context.report({
        node: literal,
        messageId: "unknown",
        data: { series: name, known: Arr.join(Rec.keys(options.series), ", ") },
      });
      return;
    }
    checkSeries({ context, script, name, series: series.value });
  }
};

/** @hime5 msch.video-series.rule Lint rule that holds each video script to the conventions of its series. */
export const videoSeries: Rule = {
  meta: {
    type: "problem",
    fixable: "code",
    messages: MESSAGES,
    schema: [{ type: "object", additionalProperties: true }],
  },
  create: (context) => {
    const options = optionsOf(context.options);
    return {
      ObjectExpression: (object): void => {
        checkBanned(context, { object, banned: options.banned ?? {} });
        if (Option.isSome(propertyOf(CUTS)(object))) {
          checkScript(context, { script: object, options });
        }
      },
    };
  },
};
