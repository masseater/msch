import { mergeValue } from "@r_masseater/msch-workspace/merge-value";
import { Array as Arr, Option, Predicate, pipe } from "effect";
import type { UserConfig } from "vite-plus";

type TextlintSection = NonNullable<UserConfig["textlint"]>;

type Source = NonNullable<TextlintSection["sources"]>[number];

type Rules = NonNullable<TextlintSection["rules"]>;

const merged =
  (own: Rules = {}) =>
  (base: Rules): Rules =>
    pipe(
      Option.some(mergeValue(base, own)),
      Option.filter((value): value is Rules => Predicate.isObject(value)),
      Option.getOrElse(() => base),
    );

const settingsFor =
  ({ rules = {}, filters = {} }: TextlintSection) =>
  (source: Source): Source => ({
    ...source,
    rules: merged(source.rules)(rules),
    filters: merged(source.filters)(filters),
  });

/** @internal */
export const sourcesPrepared = (section: TextlintSection): TextlintSection => {
  const { sources = [], ignores = [] } = section;
  return {
    ...section,
    ignores: [
      ...ignores,
      ...pipe(
        sources,
        Arr.flatMap(({ files }) => files),
      ),
    ],
    sources: pipe(sources, Arr.map(settingsFor(section))),
  };
};
