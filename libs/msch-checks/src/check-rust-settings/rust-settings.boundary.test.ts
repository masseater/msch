import { layer as nodeServicesLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Layer, Record as Rec, String as Str, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkRustSettings } from "./rust-settings.ts";
import { RUST_TABLES, settingText } from "./rust-standard.ts";

/** @hime5 msch.test.rust-settings.standard */
const STANDARD = pipe(
  RUST_TABLES,
  Arr.map(({ path, entries }) =>
    Arr.join(
      [
        `[${Arr.join(path, ".")}]`,
        ...pipe(
          Rec.toEntries(entries),
          Arr.map(([key, value]) => `${key} = ${settingText(value)}`),
        ),
      ],
      "\n",
    ),
  ),
  Arr.join("\n\n"),
);

/** @hime5 msch.test.rust-settings.workspace */
const WORKSPACE = '[workspace]\nmembers = ["app"]\nresolver = "3"\n\n';

/** @hime5 msch.test.rust-settings.package */
const PACKAGE = '[package]\nname = "app"\nversion = "0.0.0"\nedition = "2024"\n\n';

/** @hime5 msch.test.rust-settings.inherits */
const INHERITS = "[lints]\nworkspace = true\n";

/** @hime5 msch.test.rust-settings.allocator */
const ALLOCATOR =
  "#[global_allocator]\nstatic ALLOCATOR: mimalloc::MiMalloc = mimalloc::MiMalloc;\n";

/** @hime5 msch.test.rust-settings.shown-words */
const SHOWN_WORDS = 6;

const findingsFor = Effect.fn(function* findingsFor(contents: Readonly<Record<string, string>>) {
  const files = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith(contents);
  const problems = yield* checkRustSettings(root);
  return pipe(
    problems,
    Arr.map(
      ({ file, rule, message }) =>
        `${rule} ${files.relative(root, file)} ${Arr.join(Arr.take(Str.split(message, " "), SHOWN_WORDS), " ")}`,
    ),
  );
});

/** @hime5 msch.test.rust-settings.accepts-the-standard */
const acceptsTheStandard = Effect.gen(function* acceptsTheStandard() {
  const program = yield* findingsFor({
    "Cargo.toml": `${WORKSPACE}${STANDARD}\n\n[profile.dev.package."*"]\nopt-level = 1\n`,
    "app/Cargo.toml": `${PACKAGE}[dependencies]\nmimalloc = "1"\n\n${INHERITS}`,
    "app/src/main.rs": `${ALLOCATOR}\nfn main() {}\n`,
  });
  const library = yield* findingsFor({
    "Cargo.toml": `${WORKSPACE}${STANDARD}\n`,
    "app/Cargo.toml": `${PACKAGE}${INHERITS}`,
    "app/src/lib.rs": "",
  });
  const withoutRust = yield* findingsFor({ "README.md": "# x\n" });

  expect([program, library, withoutRust]).toStrictEqual([[], [], []]);
});

const lockedCrate = (name: string, version: string): string =>
  `[[package]]\nname = "${name}"\nversion = "${version}"\n`;

const profilePackage = (spec: string): string => `[profile.dev.package."${spec}"]\nopt-level = 1\n`;

/** @hime5 msch.test.rust-settings.finds-unlocked-profile-packages */
const findsUnlockedProfilePackages = Effect.gen(function* findsUnlockedProfilePackages() {
  const profiles = pipe(
    [
      "*",
      "serde",
      "serde@1",
      "serde:1.0.2",
      "https://example.com/index#serde@1.0.2",
      "https://example.com/serde#1.0.2",
      "serde@1.0.20",
      "gone",
    ],
    Arr.map(profilePackage),
    Arr.join("\n"),
  );
  const root = yield* gitRepositoryWith({
    "Cargo.toml": `${WORKSPACE}${STANDARD}\n\n${profiles}`,
    "Cargo.lock": `version = 4\n\n${lockedCrate("app", "0.0.0")}\n${lockedCrate("serde", "1.0.2")}`,
    "app/Cargo.toml": `${PACKAGE}${INHERITS}`,
    "app/src/lib.rs": "",
  });
  const problems = yield* checkRustSettings(root);

  expect(
    pipe(
      problems,
      Arr.map(({ message }) => message),
    ),
  ).toStrictEqual([
    "Cargo.lock holds no package that these tables name, so Cargo ignores them: [profile.dev.package.serde@1.0.20], [profile.dev.package.gone]. Correct the name or the version, or remove the table.",
  ]);
});

/** @hime5 msch.test.rust-settings.reports-differences */
const reportsDifferences = Effect.gen(function* reportsDifferences() {
  const found = yield* findingsFor({
    "Cargo.toml": `${WORKSPACE}${Str.replace(STANDARD, '"fat"', '"thin"')}\npanic = "abort"\n`,
    "app/Cargo.toml": `${PACKAGE}[lints.rust]\nunsafe_code = "forbid"\n`,
    "app/src/lib.rs": "",
  });

  expect(found).toStrictEqual([
    "rust-settings Cargo.toml [profile.release] does not hold these lines",
    "rust-settings Cargo.toml [profile.release] sets panic, which the other",
    "rust-settings app/Cargo.toml [lints] does not hold only workspace",
  ]);
});

/** @hime5 msch.test.rust-settings.requires-an-allocator */
const requiresAnAllocator = Effect.gen(function* requiresAnAllocator() {
  const cargo = `${WORKSPACE}${STANDARD}\n`;
  const missing = yield* findingsFor({
    "Cargo.toml": cargo,
    "app/Cargo.toml": `${PACKAGE}${INHERITS}`,
    "app/src/main.rs": "fn main() {}\n",
  });
  const unloadable = yield* findingsFor({
    "Cargo.toml": cargo,
    "app/Cargo.toml": `${PACKAGE}[lib]\ncrate-type = ["cdylib"]\n\n[dependencies]\nmimalloc = "1"\n\n${INHERITS}`,
    "app/src/lib.rs": ALLOCATOR,
  });
  const ownAllocator = yield* findingsFor({
    "Cargo.toml": cargo,
    "app/Cargo.toml": `${PACKAGE}[lib]\ncrate-type = ["cdylib"]\n\n[dependencies]\nnice-plug = { version = "1", features = ["assert_process_allocs"] }\n\n${INHERITS}`,
    "app/src/lib.rs": "",
  });

  const shared = yield* findingsFor({
    "Cargo.toml": `${Str.replace(WORKSPACE, '"app"', '"app", "lib"')}${STANDARD}\n`,
    "app/Cargo.toml": `${PACKAGE}[dependencies]\nshared = { path = "../lib" }\n\n${INHERITS}`,
    "app/src/main.rs": "fn main() {}\n",
    "lib/Cargo.toml": `${Str.replace(PACKAGE, '"app"', '"shared"')}[dependencies]\nmimalloc = "1"\n\n${INHERITS}`,
    "lib/src/lib.rs": ALLOCATOR,
  });

  expect([missing, unloadable, ownAllocator, shared]).toStrictEqual([
    ["rust-allocator app/Cargo.toml crate app builds a program or"],
    ["rust-allocator app/Cargo.toml crate app is loaded into a"],
    [],
    [],
  ]);
});

layer(Layer.mergeAll(nodeServicesLayer, fixtureLayer))("Rust settings", (it) => {
  it.effect(
    "accepts the standard tables, a library without an allocator and a repository without Rust",
    () => acceptsTheStandard,
  );

  it.effect(
    "reports a changed setting, an added setting and a crate with lints of its own",
    () => reportsDifferences,
  );

  it.effect(
    "requires a program and a loaded library to replace the allocator, unless a crate it links does",
    () => requiresAnAllocator,
  );

  it.effect(
    "reports a profile package that Cargo.lock does not hold",
    () => findsUnlockedProfilePackages,
  );
});
