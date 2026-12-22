import { Array as Arr, Predicate, Record as Rec } from "effect";

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  Predicate.isReadonlyObject(value) && !Arr.isArray(value);

/** @internal */
export const mergeValue = (base: unknown, own: unknown): unknown => {
  if (Arr.isArray(base) && Arr.isArray(own)) {
    return [...base, ...own];
  }
  if (isRecord(base) && isRecord(own)) {
    return Rec.union(base, own, mergeValue);
  }
  return own;
};
