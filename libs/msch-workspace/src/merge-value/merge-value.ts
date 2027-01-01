import { Array as Arr, Equal, Option, Predicate, Record as Rec, pipe } from "effect";

export const isPlainRecord = Predicate.compose(
  Predicate.isReadonlyObject,
  (value): value is Readonly<Record<string, unknown>> => !Arr.isArray(value),
);

export const sectionOf = (value: unknown): Readonly<Record<string, unknown>> =>
  pipe(
    Option.liftPredicate(value, isPlainRecord),
    Option.getOrElse((): Readonly<Record<string, unknown>> => ({})),
  );

export const listOf = (value: unknown): readonly unknown[] =>
  pipe(
    Option.liftPredicate(value, (list): list is readonly unknown[] => Arr.isArray(list)),
    Option.getOrElse((): readonly unknown[] => []),
  );

/** @internal */
export const mergeValue = (base: unknown, own: unknown): unknown => {
  if (Arr.isArray(base) && Arr.isArray(own)) {
    return [...base, ...own];
  }
  if (isPlainRecord(base) && isPlainRecord(own)) {
    return Rec.union(base, own, mergeValue);
  }
  return own;
};

const distinct = (value: unknown): unknown => {
  if (Arr.isArray(value)) {
    return Arr.dedupe(value);
  }
  return value;
};

/** @internal */
export const mergeDistinct = (base: unknown, own: unknown): unknown => {
  if (isPlainRecord(base) && isPlainRecord(own)) {
    return Rec.union(base, own, mergeDistinct);
  }
  return distinct(mergeValue(base, own));
};

/** @internal */
export const addsNothing = (base: unknown, own: unknown): boolean =>
  Equal.equals(mergeDistinct(base, own), base);
