import { describe, expect, it } from "@effect/vitest";
import { Effect, Option } from "effect";

import { embeddedTypes } from "./embedded-types.ts";
import { TYPES, binaryWith } from "./zstd.test.support.ts";

describe("embeddedTypes", () => {
  it.effect("finds the declarations among other compressed files", () =>
    Effect.gen(function* finds() {
      const binary = yield* binaryWith(["other file", TYPES, "a later file"]);
      const found = yield* embeddedTypes(binary);

      expect(found).toStrictEqual(Option.some(TYPES));
    }),
  );

  it.effect("finds nothing in a binary without them", () =>
    Effect.gen(function* findsNothing() {
      const binary = yield* binaryWith(["other file"]);
      const found = yield* embeddedTypes(binary);

      expect(found).toStrictEqual(Option.none());
    }),
  );
});
