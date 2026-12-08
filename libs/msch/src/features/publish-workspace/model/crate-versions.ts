import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

import { RepositoryFiles } from "#/shared/lib/repository-files.ts";

const ROOT = ".";
const SEPARATOR = "/";
const CRATE_DIRECTORIES: readonly string[] = ["", "src-tauri"];
const CRATE_MANIFEST = "Cargo.toml";
const CRATE_LOCK = "Cargo.lock";
const CRATE_NAME = /^name\s*=\s*"(?<name>[^"]+)"/mu;
const SPECIAL = /[.*+?^${}()|[\]\\]/gu;
const READ_CONCURRENCY = 4;

/** @internal */
export interface Edit {
  readonly path: string;
  readonly text: string;
}

/** @internal */
export interface Move {
  readonly from: string;
  readonly to: string;
}

/** @internal */
export interface Moved extends Move {
  readonly directory: string;
}

interface Crate {
  readonly name: string;
  readonly move: Move;
  readonly edit: Edit;
}

const escaped = (text: string): string => Str.replaceAll(SPECIAL, String.raw`\$&`)(text);

/** @internal */
export const withCrateVersion = (text: string, { from, to }: Move): string =>
  Str.replace(
    new RegExp(`^(?<field>version\\s*=\\s*")${escaped(from)}(?<end>")`, "mu"),
    `$<field>${to}$<end>`,
  )(text);

/** @internal */
export const withLockedVersion = (text: string, crate: string, { from, to }: Move): string =>
  Str.replace(
    new RegExp(
      `^(?<field>name = "${escaped(crate)}"\\nversion = ")${escaped(from)}(?<end>")`,
      "mu",
    ),
    `$<field>${to}$<end>`,
  )(text);

const pathIn = (directory: string, inner: string): string =>
  pipe(
    [directory, inner, CRATE_MANIFEST],
    Arr.filter((segment) => Str.isNonEmpty(segment) && segment !== ROOT),
    Arr.join(SEPARATOR),
  );

const nameOf = (text: string): Option.Option<string> =>
  pipe(
    Option.fromNullishOr(CRATE_NAME.exec(text)),
    Option.flatMap((found) => Option.fromNullishOr(found.groups)),
    Option.flatMap((groups) => Option.fromUndefinedOr(groups["name"])),
  );

const crateIn = (moved: Moved, path: string, own: string): Option.Option<Crate> => {
  const move = { from: moved.from, to: moved.to };
  const text = withCrateVersion(own, move);
  return pipe(
    nameOf(own),
    Option.filter(() => text !== own),
    Option.map((name): Crate => ({ name, move, edit: { path, text } })),
  );
};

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

const lockedText = (text: string, crates: readonly Crate[]): string => {
  let locked = text;
  for (const crate of crates) {
    locked = withLockedVersion(locked, crate.name, crate.move);
  }
  return locked;
};

/** @internal */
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
