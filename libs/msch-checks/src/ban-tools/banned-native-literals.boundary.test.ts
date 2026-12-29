import { layer } from "@effect/vitest";
import { TREE_SITTER_GRAMMAR } from "@r_masseater/msch-vocabulary";
import { loadLanguage, readTree } from "@r_masseater/msch-workspace/tree-sitter";
import { fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Option, pipe } from "effect";
import { expect } from "vite-plus/test";

import { decodeStringNode } from "./banned-native-literals.ts";
import { nonNullChildren } from "./banned-native-strings.ts";

/** @hime5 msch.test.banned-native-literals.rust-error-recovery */
const decodesRustLiteralsWithErrorsSafely = Effect.gen(
  function* decodesRustLiteralsWithErrorsSafely() {
    const language = yield* loadLanguage(TREE_SITTER_GRAMMAR.rust);
    const decodeSample = (literal: string): Option.Option<string> =>
      readTree({
        language,
        source: `fn f() { let _ = ${literal}; }`,
        read: (root) =>
          pipe(
            root.namedChildren,
            Arr.flatMap((item) => {
              if (item === null) {
                return [];
              }
              return item.descendantsOfType("string_literal");
            }),
            Arr.findFirst((node) => node !== null),
            Option.flatMap((node) => decodeStringNode(node, nonNullChildren, "_")),
          ),
      }).pipe(Option.flatten);

    expect(decodeSample(`"d\\u{6_f}cker"`)).toStrictEqual(Option.some("docker"));
    expect(decodeSample(`c"d\\u{6_f}cker"`)).toStrictEqual(Option.some("docker"));
    expect(decodeSample(`"d\\u{6____f}cker"`)).toStrictEqual(Option.some("docker"));
    expect(decodeSample(`"d\\u{6_____f}cker"`)).toStrictEqual(Option.some("docker"));
  },
);

layer(fixtureLayer)("banned-native-literals Rust ERROR recovery", (it) => {
  it.effect(
    "decodes underscored Rust string literals directly inside readTree without reading freed WASM nodes",
    () => decodesRustLiteralsWithErrorsSafely,
  );
});
