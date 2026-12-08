import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

/**
 * Repository root directory, dropped from crate manifest paths so they stay relative.
 * @hime5 msch.crate-versions.root
 */
const ROOT = ".";

/**
 * Joins folder segments into a repository-relative crate manifest path.
 * @hime5 msch.crate-versions.separator
 */
const SEPARATOR = "/";

/**
 * Places inside a workspace where a Rust crate may sit: the workspace itself or the src-tauri
 * folder of a Tauri app.
 * @hime5 msch.crate-versions.crate-directories
 */
const CRATE_DIRECTORIES: readonly string[] = ["", "src-tauri"];

/**
 * File name of a Rust crate manifest whose version follows the npm package it lives beside.
 * @hime5 msch.crate-versions.crate-manifest
 */
const CRATE_MANIFEST = "Cargo.toml";

/**
 * Cargo lock file at the repository root, whose entries for raised crates must move along with
 * their manifests.
 * @hime5 msch.crate-versions.crate-lock
 */
const CRATE_LOCK = "Cargo.lock";

/**
 * Matches the package name line of a Cargo manifest, so the matching entry in the lock file can be
 * found.
 * @hime5 msch.crate-versions.crate-name
 */
const CRATE_NAME = /^name\s*=\s*"(?<name>[^"]+)"/mu;

/**
 * Characters that have a meaning in regular expressions and must be escaped before a crate name or
 * version is put in a pattern.
 * @hime5 msch.crate-versions.special
 */
const SPECIAL = /[.*+?^${}()|[\]\\]/gu;

/**
 * How many crate manifests are read at once while gathering the Rust edits of a release.
 * @hime5 msch.crate-versions.read-concurrency
 */
const READ_CONCURRENCY = 4;

/**
 * A file's new full content at a repository path, to be committed in the release pull request.
 * @internal
 */
export interface Edit {
  readonly path: string;
  readonly text: string;
}

/**
 * A version change from the published value to the next one.
 * @internal
 */
export interface Move {
  readonly from: string;
  readonly to: string;
}

/**
 * A version change tied to the workspace folder it applies to, so crates in that folder can follow
 * it.
 * @internal
 */
export interface Moved extends Move {
  readonly directory: string;
}

/**
 * A Rust crate whose manifest moves with a workspace release, with the rewritten manifest and the
 * change its lock entry needs.
 */
interface Crate {
  readonly name: string;
  readonly move: Move;
  readonly edit: Edit;
}

/** Makes text safe to embed literally in a regular expression. */
const escaped = (text: string): string => Str.replaceAll(SPECIAL, String.raw`\$&`)(text);

/**
 * Rewrites the top-level version line of a Cargo manifest when it still holds the old value,
 * leaving other text alone.
 * @internal
 */
export const withCrateVersion = (text: string, { from, to }: Move): string =>
  Str.replace(
    new RegExp(`^(?<field>version\\s*=\\s*")${escaped(from)}(?<end>")`, "mu"),
    `$<field>${to}$<end>`,
  )(text);

/**
 * Rewrites the version recorded for one crate in Cargo.lock from the old value to the new one.
 * @internal
 */
export const withLockedVersion = (text: string, crate: string, { from, to }: Move): string =>
  Str.replace(
    new RegExp(
      `^(?<field>name = "${escaped(crate)}"\\nversion = ")${escaped(from)}(?<end>")`,
      "mu",
    ),
    `$<field>${to}$<end>`,
  )(text);

/**
 * Builds the repository-relative Cargo manifest path for a workspace folder and an inner crate
 * folder.
 */
const pathIn = (directory: string, inner: string): string =>
  pipe(
    [directory, inner, CRATE_MANIFEST],
    Arr.filter((segment) => Str.isNonEmpty(segment) && segment !== ROOT),
    Arr.join(SEPARATOR),
  );

/** Reads the crate name declared in Cargo manifest text. */
const nameOf = (text: string): Option.Option<string> =>
  pipe(
    Option.fromNullishOr(CRATE_NAME.exec(text)),
    Option.flatMap((found) => Option.fromNullishOr(found.groups)),
    Option.flatMap((groups) => Option.fromUndefinedOr(groups["name"])),
  );

/**
 * Turns a Cargo manifest into a crate to raise when it is named and its version matched the
 * workspace's old version.
 */
const crateIn = (moved: Moved, path: string, own: string): Option.Option<Crate> => {
  const move = { from: moved.from, to: moved.to };
  const text = withCrateVersion(own, move);
  return pipe(
    nameOf(own),
    Option.filter(() => text !== own),
    Option.map((name): Crate => ({ name, move, edit: { path, text } })),
  );
};

/** Finds the Rust crates in a raised workspace whose versions must follow its npm version. */
const cratesOf = Effect.fn("publish.cratesOf")(function* cratesOf(moved: Moved) {
  const files = yield* RepositoryFiles;
  const found = yield* Effect.forEach(
    CRATE_DIRECTORIES,
    (inner) => {
      const path = pathIn(moved.directory, inner);
      return Effect.map(
        files.readFile(path),
        Option.flatMap((own) => crateIn(moved, path, own)),
      );
    },
    { concurrency: READ_CONCURRENCY },
  );
  return Arr.getSomes(found);
});

/** Applies every crate's version change to the Cargo.lock text. */
const lockedText = (text: string, crates: readonly Crate[]): string => {
  let locked = text;
  for (const crate of crates) {
    locked = withLockedVersion(locked, crate.name, crate.move);
  }
  return locked;
};

/**
 * Gathers the Cargo manifest and lock file rewrites that keep Rust crates in step with the npm
 * versions a release raises.
 * @internal
 */
export const crateEdits = Effect.fn("publish.crateEdits")(function* crateEdits(
  moves: readonly Moved[],
) {
  const files = yield* RepositoryFiles;
  const nested = yield* Effect.forEach(moves, cratesOf, { concurrency: READ_CONCURRENCY });
  const crates = Arr.flatten(nested);
  const lock = yield* files.readFile(CRATE_LOCK);
  const locked = pipe(
    lock,
    Option.filter(() => Arr.isReadonlyArrayNonEmpty(crates)),
    Option.map((text): Edit => ({ path: CRATE_LOCK, text: lockedText(text, crates) })),
  );
  return [
    ...pipe(
      crates,
      Arr.map(({ edit }) => edit),
    ),
    ...Option.toArray(locked),
  ];
});
