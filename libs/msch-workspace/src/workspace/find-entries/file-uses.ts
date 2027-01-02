import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, pipe } from "effect";

import type { DeclaringWorkspace, UsedDependencies } from "./declared-dependencies.ts";

/** @hime5 msch.file-uses.read-concurrency */
const READ_CONCURRENCY = 16;

/** @hime5 msch.file-uses.using-file */
export interface UsingFile {
  readonly file: string;
  readonly text: string;
  readonly owner: DeclaringWorkspace;
}

/** @hime5 msch.file-uses.reading */
export interface Reading {
  readonly covers: (file: string) => boolean;
  readonly mayName: (owner: DeclaringWorkspace) => (text: string) => boolean;
  readonly namesIn: (source: UsingFile) => Effect.Effect<readonly string[], never, RepositoryFiles>;
}

/** @hime5 msch.file-uses.owners */
export interface Owners {
  readonly root: string;
  readonly ownerOf: (file: string) => DeclaringWorkspace;
}

const usesIn = Effect.fn(function* usesIn(
  { root, ownerOf }: Owners,
  { mayName, namesIn }: Reading,
  file: string,
) {
  const files = yield* RepositoryFiles;
  const owner = ownerOf(file);
  const text = yield* files.readFile(files.join(root, file));
  const naming = pipe(text, Option.filter(mayName(owner)));
  if (Option.isNone(naming)) {
    return Option.none<UsedDependencies>();
  }
  const names = yield* namesIn({ file, text: naming.value, owner });
  return Option.some<UsedDependencies>({
    directory: owner.directory,
    names: Arr.intersection(owner.declared, names),
  });
});

/** @internal */
export const fileUses = Effect.fn(function* fileUses(owners: Owners, reading: Reading) {
  const files = yield* RepositoryFiles;
  const listed = yield* files.listedFiles(owners.root);
  const found = yield* Effect.forEach(
    pipe(listed, Arr.filter(reading.covers)),
    (file) => usesIn(owners, reading, file),
    { concurrency: READ_CONCURRENCY },
  );
  return Arr.getSomes(found);
});
