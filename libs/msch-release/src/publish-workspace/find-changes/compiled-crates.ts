import { CARGO_LOCK_FILE, CARGO_TOML_FILE } from "@r_masseater/msch-vocabulary";
import { isShipped } from "@r_masseater/msch-workspace/shipped-files";
import { decodeVersionedPackageJson } from "@r_masseater/pnpm-files/npm";
import { baseName, parent } from "@r_masseater/quinvaro";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Predicate, pipe } from "effect";

import { ROOT } from "#/publish-workspace/release-package.ts";
import { packageNameIn } from "#/publish-workspace/toml-version.ts";

import { lockMessages, reachedIn } from "./locked-crates.ts";
import { under } from "./shipped-files.ts";

/** @hime5 msch.compiled-crates.read-concurrency */
const READ_CONCURRENCY = 4;

/** @hime5 msch.compiled-crates.crate */
interface Crate {
  readonly name: string;
  readonly directory: string;
}

/** @hime5 msch.compiled-crates.compiled */
interface Compiled {
  readonly paths: readonly string[];
  readonly messages: readonly string[];
}

/** @hime5 msch.compiled-crates.nothing */
const NOTHING: Compiled = { paths: [], messages: [] };

const hasNative = (text: string): boolean =>
  pipe(
    decodeVersionedPackageJson(text),
    Option.exists(({ native }) => Predicate.isNotUndefined(native)),
  );

const crateAt = Effect.fn(function* crateAt(file: string) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(file);
  return pipe(
    text,
    Option.flatMap(packageNameIn),
    Option.map((name): Crate => ({ name, directory: parent(file) })),
  );
});

/** @hime5 msch.compiled-crates.repository-crates */
const repositoryCrates = Effect.gen(function* repositoryCrates() {
  const files = yield* RepositoryFiles;
  const listed = yield* files.listedFiles(ROOT);
  const manifests = pipe(
    listed,
    Arr.filter((file) => baseName(file) === CARGO_TOML_FILE && isShipped(file)),
  );
  const found = yield* Effect.forEach(manifests, crateAt, { concurrency: READ_CONCURRENCY });
  return Arr.getSomes(found);
});

/** @internal */
export const compiledCrates = Effect.fn(function* compiledCrates(
  { directory, text }: { readonly directory: string; readonly text: string },
  since: string,
  head: string,
) {
  if (!hasNative(text)) {
    return NOTHING;
  }
  const files = yield* RepositoryFiles;
  const crates = yield* repositoryCrates;
  const roots = pipe(
    crates,
    Arr.filter((crate) => under([directory])(crate.directory)),
    Arr.map(({ name }) => name),
  );
  const lock = yield* files.readFile(CARGO_LOCK_FILE);
  const local = pipe(
    Option.toArray(lock),
    Arr.flatMap((held) => reachedIn(held, roots).local),
  );
  return {
    paths: pipe(
      crates,
      Arr.filter(({ name }) => Arr.contains(local, name)),
      Arr.map((crate) => crate.directory),
    ),
    messages: yield* lockMessages(roots, since, head),
  } satisfies Compiled;
});
