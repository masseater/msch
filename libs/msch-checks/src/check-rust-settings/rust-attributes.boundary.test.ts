import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, String as Str, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkRustAttributes } from "./rust-attributes.ts";

/** @hime5 msch.test.rust-attributes.relaxed */
const RELAXED = `#![allow(dead_code)]

#[expect(clippy::unwrap_used, reason = "tested")]
fn first() {
    #[allow(unused_variables)]
    let second = 1;
}

#[cfg_attr(all(test, unix), allow(dead_code), cfg_attr(windows, expect(unused)))]
fn third() {}

macro_rules! plugin {
    () => {
        #[allow(unsafe_code)]
        mod hidden {
            #![expect(unused)]
        }
    };
}

#[r#allow(dead_code)]
fn raw() {}

#[expect(unsafe_code)]
fn unexplained() {}

#[expect(unsafe_code, reason = " ")]
fn blank() {}

#[expect(unsafe_code, clippy::unwrap_used, reason = "tested")]
fn mixed() {}

#[allow(unsafe_code, reason = "tested")]
fn allowed() {}

mod whole {
    #![expect(unsafe_code, reason = "tested")]
}
`;

/** @hime5 msch.test.rust-attributes.unsafe-code */
const UNSAFE = `#[expect(unsafe_code, reason = "loading a plugin runs its native code")]
fn entry() {}

#[expect(
    unsafe_code,
    reason = "the host declares the callbacks unsafe",
)]
fn callback() {}

#[cfg_attr(unix, expect(unsafe_code, reason = "the handle is borrowed"))]
fn handle() {}

macro_rules! plugin {
    () => {
        #[expect(unsafe_code, reason = "the addon exports C symbols")]
        mod hidden {}
    };
}
`;

/** @hime5 msch.test.rust-attributes.strict */
const STRICT = `#![deny(dead_code)]

#[cfg_attr(allow, derive(Debug))]
#[doc = "#[allow(dead_code)]"]
struct Allowed {
    allow: Option<u8>,
}

// #[allow(dead_code)]
fn read(given: Allowed) -> u8 {
    let list = vec![allow(given.allow), 1];
    println!("#![allow(dead_code)] {:?}", list);
    given.allow.expect("#[expect(unused)]")
}
`;

const findingsFor = Effect.fn(function* findingsFor(contents: Readonly<Record<string, string>>) {
  const files = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith(contents);
  const problems = yield* checkRustAttributes(root);
  return pipe(
    problems,
    Arr.map(
      ({ file, line, rule, message }) =>
        `${rule} ${files.relative(root, file)}:${String(line)} ${Arr.headNonEmpty(Str.split(message, " "))}`,
    ),
    (shown) => Arr.sort(shown, Str.Order),
  );
});

/** @hime5 msch.test.rust-attributes.reports-every-form */
const reportsEveryForm = Effect.gen(function* reportsEveryForm() {
  const found = yield* findingsFor({ "libs/app/src/lib.rs": RELAXED });

  expect(found).toStrictEqual([
    "rust-lint-attribute libs/app/src/lib.rs:1 allow",
    "rust-lint-attribute libs/app/src/lib.rs:14 allow",
    "rust-lint-attribute libs/app/src/lib.rs:16 expect",
    "rust-lint-attribute libs/app/src/lib.rs:21 allow",
    "rust-lint-attribute libs/app/src/lib.rs:24 expect",
    "rust-lint-attribute libs/app/src/lib.rs:27 expect",
    "rust-lint-attribute libs/app/src/lib.rs:3 expect",
    "rust-lint-attribute libs/app/src/lib.rs:30 expect",
    "rust-lint-attribute libs/app/src/lib.rs:33 allow",
    "rust-lint-attribute libs/app/src/lib.rs:37 expect",
    "rust-lint-attribute libs/app/src/lib.rs:5 allow",
    "rust-lint-attribute libs/app/src/lib.rs:9 allow",
    "rust-lint-attribute libs/app/src/lib.rs:9 expect",
  ]);
});

/** @hime5 msch.test.rust-attributes.accepts-other-uses */
const acceptsOtherUses = Effect.gen(function* acceptsOtherUses() {
  const found = yield* findingsFor({ "libs/app/src/lib.rs": STRICT });

  expect(found).toStrictEqual([]);
});

/** @hime5 msch.test.rust-attributes.accepts-reasoned-unsafe */
const acceptsReasonedUnsafe = Effect.gen(function* acceptsReasonedUnsafe() {
  const found = yield* findingsFor({ "libs/app/src/lib.rs": UNSAFE });

  expect(found).toStrictEqual([]);
});

/** @hime5 msch.test.rust-attributes.leaves-code-of-others */
const leavesCodeOfOthers = Effect.gen(function* leavesCodeOfOthers() {
  const found = yield* findingsFor({
    ".gitattributes": "libs/app/src/protocol.rs linguist-generated\n",
    "libs/app/src/protocol.rs": RELAXED,
    "libs/app/src/generated/tables.rs": RELAXED,
    "libs/app/upstream/src/lib.rs": RELAXED,
    "patches/crates/egui/src/lib.rs": RELAXED,
  });

  expect(found).toStrictEqual([]);
});

layer(fixtureLayer)("checkRustAttributes", (it) => {
  it.effect(
    "finds allow and expect on a file, an item, a statement, in cfg_attr and in a macro",
    () => reportsEveryForm,
  );

  it.effect("accepts the same words outside a lint attribute", () => acceptsOtherUses);

  it.effect("accepts a reasoned expect of unsafe_code on one item", () => acceptsReasonedUnsafe);

  it.effect("leaves out generated, vendored and patched code", () => leavesCodeOfOthers);
});
