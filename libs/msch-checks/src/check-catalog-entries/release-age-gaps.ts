import { lockedPackages } from "@r_masseater/msch-workspace/locked-packages";
import type { fieldsOf } from "@r_masseater/msch-workspace/package";
import { selects } from "@r_masseater/quinvaro/glob";
import { Array as Arr, Effect, Option, Order, Schema, pipe } from "effect";

type Fields = ReturnType<typeof fieldsOf>;

/** @hime5 msch.release-age-gaps.no-wait */
const NO_WAIT = 0;

/** @hime5 msch.release-age-gaps.names */
const Names = Schema.Array(Schema.String);

/** @hime5 msch.release-age-gaps.rule-without-waiting */
const RuleWithoutWaiting = Schema.Struct({
  matchPackageNames: Names,
  minimumReleaseAge: Schema.Null,
});

/** @hime5 msch.release-age-gaps.preset */
const Preset = Schema.Struct({ packageRules: Schema.Array(Schema.Unknown) });

const decodeRule = Schema.decodeUnknownOption(RuleWithoutWaiting);
const decodeNames = Schema.decodeUnknownOption(Names);
const decodeNoWait = Schema.decodeUnknownOption(Schema.Literal(NO_WAIT));

const raisedAtOnceFrom = (
  presetSettings: Readonly<Record<string, unknown>>,
): readonly ReturnType<typeof selects>[] =>
  pipe(
    Schema.decodeUnknownOption(Preset)(presetSettings),
    Option.match({
      onNone: (): readonly ReturnType<typeof selects>[] => [],
      onSome: ({ packageRules }) =>
        pipe(
          packageRules,
          Arr.map((rule) => decodeRule(rule)),
          Arr.getSomes,
          Arr.map(({ matchPackageNames }) => selects(matchPackageNames)),
        ),
    }),
  );

const isRaisedAtOnce =
  (raisedAtOnce: readonly ReturnType<typeof selects>[]) =>
  (name: string): boolean =>
    pipe(
      raisedAtOnce,
      Arr.some((matches) => matches(name)),
    );

export const releaseAgeGaps = Effect.fn(function* releaseAgeGaps(
  root: string,
  settings: Fields,
  presetSettings: Readonly<Record<string, unknown>>,
) {
  if (Option.isSome(decodeNoWait(settings["minimumReleaseAge"]))) {
    return [];
  }
  const locked = yield* lockedPackages(root);
  const raised = isRaisedAtOnce(raisedAtOnceFrom(presetSettings));
  const isExcluded = pipe(
    decodeNames(settings["minimumReleaseAgeExclude"]),
    Option.getOrElse((): readonly string[] => []),
    selects,
  );
  return pipe(
    locked,
    Arr.map(([name]) => name),
    Arr.dedupe,
    Arr.filter((name) => raised(name) && !isExcluded(name)),
    Arr.sortBy(Order.String),
  );
});
