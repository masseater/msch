import { SCRIPT_EXTENSIONS } from "@r_masseater/glossary";
import { JSX_MODULE_EXTENSIONS } from "@r_masseater/msch-vocabulary";
import { childrenOf } from "@r_masseater/msch-workspace/workspace";
import { hasExtension } from "@r_masseater/quinvaro";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Schema, String as Str, pipe } from "effect";

import { scriptOf } from "#/literal-strings/index.ts";

/** @hime5 msch.unnamed-spans.read-concurrency */
const READ_CONCURRENCY = 16;

/** @hime5 msch.unnamed-spans.effect-fn */
const EFFECT_FN = "Effect.fn";

const isScript = hasExtension(new Set([...SCRIPT_EXTENSIONS, ...JSX_MODULE_EXTENSIONS]));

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

const spansIn = Effect.fn(function* spansIn(file: string) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(file);
  const source = pipe(text, Option.filter(Str.includes(EFFECT_FN)));
  if (Option.isNone(source)) {
    return [];
  }
  const script = yield* scriptOf(file, source.value);
  return pipe(
    Option.toArray(script),
    Arr.flatMap(({ program }) => callsIn(program)),
    Arr.map((start): UnnamedSpan => ({ file, source: source.value, start })),
  );
});

export const unnamedSpans = Effect.fn(function* unnamedSpans(root: string) {
  const files = yield* RepositoryFiles;
  const listed = yield* files.listedFiles(root);
  const found = yield* Effect.forEach(
    pipe(listed, Arr.filter(isScript)),
    (file) => spansIn(files.join(root, file)),
    { concurrency: READ_CONCURRENCY },
  );
  return Arr.flatten(found);
});
