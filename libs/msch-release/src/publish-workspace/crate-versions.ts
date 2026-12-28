import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

import {
  packageNameIn,
  replaceLockedPackageVersion,
  replacePackageVersion,
} from "./toml-version.ts";

/** @hime5 msch.crate-versions.root */
const ROOT = ".";

/** @hime5 msch.crate-versions.separator */
const SEPARATOR = "/";

/** @hime5 msch.crate-versions.crate-directories */
const CRATE_DIRECTORIES: readonly string[] = ["", "src-tauri", "crate"];

/**
 * @hime5 msch.crate-versions.crate-manifest
 * @internal
 */
export const CRATE_MANIFEST = "Cargo.toml";

/**
 * @hime5 msch.crate-versions.crate-lock
 * @internal
 */
export const CRATE_LOCK = "Cargo.lock";

/** @hime5 msch.crate-versions.read-concurrency */
const READ_CONCURRENCY = 4;

/**
 * @hime5 msch.crate-versions.edit
 * @internal
 */
export interface Edit {
  readonly path: string;
  readonly text: string;
}

/**
 * @hime5 msch.crate-versions.move
 * @internal
 */
export interface Move {
  readonly from: string;
  readonly to: string;
}

/**
 * @hime5 msch.crate-versions.moved
 * @internal
 */
export interface Moved extends Move {
  readonly directory: string;
}

/** @hime5 msch.crate-versions.crate */
interface Crate {
  readonly name: string;
  readonly move: Move;
  readonly edit: Edit;
}

/** @internal */
export const withCrateVersion = (text: string, { from, to }: Move): string =>
  replacePackageVersion(text, from, to);

/** @internal */
export const withLockedVersion = (text: string, crate: string, { from, to }: Move): string =>
  replaceLockedPackageVersion(text, crate, from, to);

const pathIn = (directory: string, inner: string): string =>
  pipe(
    [directory, inner, CRATE_MANIFEST],
    Arr.filter((segment) => Str.isNonEmpty(segment) && segment !== ROOT),
    Arr.join(SEPARATOR),
  );

const crateIn = (moved: Moved, path: string, own: string): Option.Option<Crate> => {
  const move = { from: moved.from, to: moved.to };
  const text = withCrateVersion(own, move);
  return pipe(
    packageNameIn(own),
    Option.filter(() => text !== own),
    Option.map((name): Crate => ({ name, move, edit: { path, text } })),
  );
};

const cratesOf = Effect.fn(function* cratesOf(moved: Moved) {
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

const lockedText = (text: string, crates: readonly Crate[]): string => {
  let locked = text;
  for (const crate of crates) {
    locked = withLockedVersion(locked, crate.name, crate.move);
  }
  return locked;
};

/** @internal */
export const crateEdits = Effect.fn(function* crateEdits(moves: readonly Moved[]) {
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
