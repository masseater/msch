import { Array as Arr, Option, String as Str, pipe } from "effect";
import type { Checker, Type } from "tsrs/sync";

/** @hime5 msch.effect-types.effect-type-id */
const EFFECT_TYPE_ID = "~effect/Effect";

/** @hime5 msch.effect-types.type-id-prefix */
const TYPE_ID_PREFIX = "~effect/";

/** @hime5 msch.effect-types.channel */
type Channel = "_A" | "_E";

/** @hime5 msch.effect-types.effect-channels */
interface EffectChannels {
  readonly success: Type;
  readonly failure: Type;
}

export const propertyType =
  (checker: Checker, name: string) =>
  (type: Type): Option.Option<Type> =>
    Option.fromNullishOr(checker.getTypeOfPropertyOfType(type, name));

export const returnedType = (type: Type): Option.Option<Type> =>
  pipe(
    Arr.head(type.getCallSignatures()),
    Option.map((signature) => signature.getReturnType()),
  );

const channelOf =
  (checker: Checker, channel: Channel) =>
  (variance: Type): Option.Option<Type> =>
    pipe(variance, propertyType(checker, channel), Option.flatMap(returnedType));

export const effectChannels =
  (checker: Checker) =>
  (type: Type): Option.Option<EffectChannels> =>
    pipe(
      type,
      propertyType(checker, EFFECT_TYPE_ID),
      Option.flatMap((variance) =>
        Option.all({
          success: channelOf(checker, "_A")(variance),
          failure: channelOf(checker, "_E")(variance),
        }),
      ),
    );

export const heldValue =
  (checker: Checker) =>
  (type: Type): Option.Option<Type> =>
    pipe(
      type.getProperties(),
      Arr.findFirst(({ name }) => Str.startsWith(TYPE_ID_PREFIX)(name)),
      Option.flatMap(({ name }) => propertyType(checker, name)(type)),
      Option.flatMap(channelOf(checker, "_A")),
    );

export const isIntrinsicNamed =
  (names: readonly string[]) =>
  (type: Type): boolean =>
    type.isIntrinsicType() && Arr.contains(names, type.intrinsicName);

export const membersOf = (type: Type): readonly Type[] => {
  if (type.isUnionType()) {
    return pipe(type.getTypes(), Arr.flatMap(membersOf));
  }
  return [type];
};
