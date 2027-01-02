import { Effect, Option } from "effect";

const ownSpan = Effect.fn(function* ownSpan() {
  return yield* Effect.option(Effect.currentSpan);
});

/** @hime5 msch.records-unnamed.installed-effect */
export const recordsUnnamed = Effect.gen(function* recordsUnnamed() {
  const around = yield* Effect.option(Effect.currentSpan);
  const inside = yield* ownSpan();
  return Option.exists(
    inside,
    ({ spanId }) => !Option.exists(around, (outer) => outer.spanId === spanId),
  );
});
