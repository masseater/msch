import { isPlainRecord } from "@r_masseater/msch-workspace/merge-value";
import type { sectionOf } from "@r_masseater/msch-workspace/merge-value";
import type { definePreset } from "@r_masseater/vpa-presets";
import {
  Array as Arr,
  Effect,
  Option,
  Predicate,
  Record as Rec,
  Result,
  Schema,
  pipe,
} from "effect";
import type { UserConfig } from "vite-plus";

type Preset = ReturnType<typeof definePreset>;

type Section = ReturnType<typeof sectionOf>;

/** @hime5 msch.own-sections.preset */
const PresetChoice = Schema.declare(
  (choice): choice is Preset =>
    Predicate.hasProperty(choice, "bodyFor") && Predicate.isFunction(choice.bodyFor),
);

/** @hime5 msch.own-sections.loaded-part */
const LoadedPart = Schema.declare((part): part is () => unknown => Predicate.isFunction(part));

const isPreset = Schema.is(PresetChoice);

const isLoaded = Schema.is(LoadedPart);

const partOf =
  (key: string) =>
  (preset: Preset): Option.Option<unknown> =>
    pipe(
      preset.bodyFor(true),
      Result.getSuccess,
      Option.flatMap(({ parts }) => Option.fromUndefinedOr(parts)),
      Option.flatMap((parts) => Rec.get<string, unknown>(parts, key)),
    );

const evaluated = (part: unknown): Effect.Effect<unknown> => {
  if (isLoaded(part)) {
    return Effect.promise(() => Promise.resolve(part()));
  }
  return Effect.succeed(part);
};

export const ownSections = Effect.fn(function* ownSections(given: UserConfig, key: string) {
  const parts = pipe(
    Rec.values<string, unknown>(given.presets ?? {}),
    Arr.filter(isPreset),
    Arr.map(partOf(key)),
    Arr.getSomes,
  );
  const written = yield* Effect.forEach(parts, evaluated, { concurrency: "unbounded" });
  const direct = Rec.get<string, unknown>({ ...given }, key);
  const sections: readonly Section[] = pipe(
    [...Option.toArray(direct), ...written],
    Arr.filter(isPlainRecord),
  );
  return sections;
});
