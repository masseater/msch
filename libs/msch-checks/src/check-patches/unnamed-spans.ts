import { childrenOf } from "@r_masseater/msch-workspace/workspace";
import { Array as Arr, Effect, Option, Schema, String as Str, pipe } from "effect";

import { writtenScripts } from "#/literal-strings/index.ts";

/** @hime5 msch.unnamed-spans.effect-fn */
const EFFECT_FN = "Effect.fn";

/** @hime5 msch.unnamed-spans.named */
const Named = Schema.Struct({
  type: Schema.Literal("Identifier"),
  name: Schema.Literals(["Effect", "fn"]),
});

/** @hime5 msch.unnamed-spans.argument */
const Argument = Schema.Struct({
  type: Schema.String,
  value: Schema.optional(Schema.Unknown),
});

/** @hime5 msch.unnamed-spans.effect-fn-call */
const EffectFnCall = Schema.Struct({
  type: Schema.Literal("CallExpression"),
  start: Schema.Finite,
  callee: Schema.Struct({ object: Named, property: Named }),
  arguments: Schema.Array(Argument),
});

const decodeCall = Schema.decodeUnknownOption(EffectFnCall);

const isText = ({ type, value }: typeof Argument.Type): boolean =>
  type === "TemplateLiteral" || Str.isString(value);

const callsIn = (node: unknown): readonly number[] => {
  const own = pipe(
    decodeCall(node),
    Option.filter(
      ({ callee, arguments: given }) =>
        callee.object.name === "Effect" &&
        callee.property.name === "fn" &&
        !Option.exists(Arr.head(given), isText),
    ),
    Option.map(({ start }) => start),
    Option.toArray,
  );
  return [...own, ...pipe(childrenOf(node), Arr.flatMap(callsIn))];
};

/** @hime5 msch.unnamed-spans.unnamed-span */
interface UnnamedSpan {
  readonly file: string;
  readonly source: string;
  readonly start: number;
}

export const unnamedSpans = Effect.fn(function* unnamedSpans(root: string) {
  const scripts = yield* writtenScripts(root, () => true, Str.includes(EFFECT_FN));
  return pipe(
    scripts,
    Arr.flatMap(({ file, source, program }) =>
      pipe(
        callsIn(program),
        Arr.map((start): UnnamedSpan => ({ file, source, start })),
      ),
    ),
  );
});
