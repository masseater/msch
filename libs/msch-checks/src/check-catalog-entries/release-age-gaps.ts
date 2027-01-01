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

const decodePreset = Schema.decodeUnknownOption(Preset);
const decodeRule = Schema.decodeUnknownOption(RuleWithoutWaiting);
const decodeExcluded = Schema.decodeUnknownOption(Schema.Union([Schema.String, Names]));
const decodeNoWait = Schema.decodeUnknownOption(Schema.Literal(NO_WAIT));

type Patterns = (typeof RuleWithoutWaiting.Type)["matchPackageNames"];

const raisedAtOnceBy = (presetSettings: Readonly<Record<string, unknown>>): readonly Patterns[] =>
  pipe(
    Option.toArray(decodePreset(presetSettings)),
    Arr.flatMap(({ packageRules }) => packageRules),
    Arr.map((rule) => decodeRule(rule)),
    Arr.getSomes,
    Arr.map(({ matchPackageNames }) => matchPackageNames),
  );

const entryFor =
  (rules: readonly Patterns[]) =>
  (name: string): Option.Option<string> =>
    pipe(
      rules,
      Arr.findFirst((patterns) => selects(patterns)(name)),
      Option.flatMap(Arr.findFirst((pattern) => selects([pattern])(name))),
    );

export const ageExcludes = (settings: Fields): readonly string[] =>
  pipe(
    decodeExcluded(settings["minimumReleaseAgeExclude"]),
    Option.match({ onNone: (): readonly string[] => [], onSome: Arr.ensure }),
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
  const isExcluded = selects(ageExcludes(settings));
  const entryOf = entryFor(raisedAtOnceBy(presetSettings));
  return pipe(
    locked,
    Arr.map(([name]) => name),
    Arr.filter((name) => !isExcluded(name)),
    Arr.map(entryOf),
    Arr.getSomes,
    Arr.dedupe,
    Arr.sortBy(Order.String),
  );
});
