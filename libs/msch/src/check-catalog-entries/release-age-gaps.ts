import { selects } from "@r_masseater/quinvaro/glob";
import { Array as Arr, Effect, Option, Order, Schema, pipe } from "effect";

import { RENOVATE_PRESET_SETTINGS } from "#/config/index.ts";
import { lockedPackages } from "#/locked-packages.ts";
import type { Fields } from "#/package/index.ts";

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

/** @hime5 msch.release-age-gaps.raised-at-once */
const RAISED_AT_ONCE = pipe(
  Schema.decodeUnknownOption(Preset)(RENOVATE_PRESET_SETTINGS),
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

const isRaisedAtOnce = (name: string): boolean =>
  pipe(
    RAISED_AT_ONCE,
    Arr.some((matches) => matches(name)),
  );

export const releaseAgeGaps = Effect.fn(function* releaseAgeGaps(root: string, settings: Fields) {
  if (Option.isSome(decodeNoWait(settings["minimumReleaseAge"]))) {
    return [];
  }
  const locked = yield* lockedPackages(root);
  const isExcluded = pipe(
    decodeNames(settings["minimumReleaseAgeExclude"]),
    Option.getOrElse((): readonly string[] => []),
    selects,
  );
  return pipe(
    locked,
    Arr.map(([name]) => name),
    Arr.dedupe,
    Arr.filter((name) => isRaisedAtOnce(name) && !isExcluded(name)),
    Arr.sortBy(Order.String),
  );
});
