import { CARGO_TOML_FILE } from "@r_masseater/msch-vocabulary";
import { cratesIn } from "@r_masseater/msch-workspace/workspace";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Equal, Option, Record as Rec, String as Str, pipe } from "effect";

import { manifestTable, tableAt } from "./manifest-tables.ts";
import type { Table } from "./manifest-tables.ts";
import { unlockedProfilePackages } from "./profile-packages.ts";
import { repeatedVersionProblems } from "./repeated-versions.ts";
import { allocatorProblems } from "./rust-allocator.ts";
import { CARGO_CONFIG_TABLES, RUST_TABLES, settingText } from "./rust-standard.ts";
import type { RustTable } from "./rust-standard.ts";

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.rust-settings.rule */
const RULE: RuleName = "rust-settings";

/** @hime5 msch.rust-settings.manifest */
const MANIFEST = CARGO_TOML_FILE;

/** @hime5 msch.rust-settings.lockfile */
const LOCKFILE = "Cargo.lock";

/** @hime5 msch.rust-settings.file-start */
const FILE_START = 1;

/** @hime5 msch.rust-settings.read-concurrency */
const READ_CONCURRENCY = 8;

/** @hime5 msch.rust-settings.cargo-config */
const CARGO_CONFIG = ".cargo/config.toml";

/** @hime5 msch.rust-settings.profile-overrides */
const PROFILE_OVERRIDES = new Set(["package", "build-override"]);

/** @hime5 msch.rust-settings.inherited-lints */
const INHERITED_LINTS = { workspace: true };

const problemIn = (file: string, message: string): Problem => ({
  file,
  line: FILE_START,
  column: FILE_START,
  rule: RULE,
  message,
});

const listedProblem = (
  file: string,
  found: readonly string[],
  message: (listed: string) => string,
): readonly Problem[] => {
  if (Arr.isReadonlyArrayEmpty(found)) {
    return [];
  }
  return [problemIn(file, message(Arr.join(found, ", ")))];
};

const tableName = (path: readonly string[]): string =>
  pipe(
    path,
    Arr.map((key) => {
      if (Str.includes("(")(key)) {
        return `'${key}'`;
      }
      return key;
    }),
    Arr.join("."),
  );

const tableProblems =
  (file: string, manifest: Table) =>
  ({ path, entries }: RustTable): readonly Problem[] => {
    const name = tableName(path);
    const written = tableAt(manifest, path);
    const differing = pipe(
      Rec.toEntries(entries),
      Arr.filter(([key, value]) => !Equal.equals(written[key], value)),
      Arr.map(([key, value]) => `${key} = ${settingText(value)}`),
    );
    const added = pipe(
      Rec.keys(written),
      Arr.filter((key) => !Rec.has(entries, key) && !PROFILE_OVERRIDES.has(key)),
    );
    return [
      ...listedProblem(
        file,
        differing,
        (lines) =>
          `[${name}] does not hold these lines of the standard that every repository builds Rust with: ${lines}. Write them there.`,
      ),
      ...listedProblem(
        file,
        added,
        (keys) =>
          `[${name}] sets ${keys}, which the other repositories do not. Remove it, or add it to the standard in msch if every repository should have it.`,
      ),
    ];
  };

const inheritanceProblems = (file: string, manifest: Table): readonly Problem[] =>
  pipe(
    [tableAt(manifest, ["lints"])],
    Arr.filter((lints) => !Equal.equals(lints, INHERITED_LINTS)),
    Arr.map(() =>
      problemIn(
        file,
        "[lints] does not hold only workspace = true, so this crate is checked with other lints than the workspace. Replace its lint tables with [lints] and workspace = true.",
      ),
    ),
  );

const profileProblems = Effect.fn(function* profileProblems(root: string, manifest: Table) {
  const files = yield* RepositoryFiles;
  const lockfile = yield* files.readFile(files.join(root, LOCKFILE));
  return listedProblem(
    files.join(root, MANIFEST),
    pipe(
      Option.toArray(lockfile),
      Arr.flatMap((text) => unlockedProfilePackages(manifest, text)),
    ),
    (tables) =>
      `Cargo.lock holds no package that these tables name, so Cargo ignores them: ${tables}. Correct the name or the version, or remove the table.`,
  );
});

const linkerProblems = Effect.fn(function* linkerProblems(root: string) {
  const files = yield* RepositoryFiles;
  const file = files.join(root, CARGO_CONFIG);
  const source = yield* files.readFile(file);
  const config = pipe(
    source,
    Option.getOrElse(() => ""),
    manifestTable,
  );
  return pipe(CARGO_CONFIG_TABLES, Arr.flatMap(tableProblems(file, config)));
});

/** @internal */
export const checkRustSettings = Effect.fn(function* checkRustSettings(root: string) {
  const files = yield* RepositoryFiles;
  const file = files.join(root, MANIFEST);
  const source = yield* files.readFile(file);
  if (Option.isNone(source)) {
    return [];
  }
  const manifest = manifestTable(source.value);
  const crates = yield* cratesIn(root);
  const manifests = yield* Effect.forEach(
    crates,
    (crate) =>
      pipe(
        files.readFile(crate.manifest),
        Effect.map(Option.getOrElse(() => "")),
        Effect.map((text) => ({ crate, text, manifest: manifestTable(text) })),
      ),
    { concurrency: READ_CONCURRENCY },
  );
  const allocators = yield* allocatorProblems(root, manifests);
  return [
    ...repeatedVersionProblems([
      { file, text: source.value },
      ...pipe(
        manifests,
        Arr.map(({ crate, text }) => ({ file: crate.manifest, text })),
        Arr.filter((member) => member.file !== file),
      ),
    ]),
    ...pipe(RUST_TABLES, Arr.flatMap(tableProblems(file, manifest))),
    ...pipe(
      manifests,
      Arr.flatMap((own) => inheritanceProblems(own.crate.manifest, own.manifest)),
    ),
    ...(yield* linkerProblems(root)),
    ...allocators,
    ...(yield* profileProblems(root, manifest)),
  ];
});
