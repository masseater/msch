import { PACKAGE_JSON_FILE } from "@r_masseater/glossary";
import { decodePackageJson } from "@r_masseater/pnpm-files/npm";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, pipe } from "effect";

import { publicEntryFilesOf } from "./public-entry-files.ts";
import { publicEntryNamesIn } from "./public-entry-names.ts";

const manifestAt = Effect.fn(function* manifestAt(directory: string) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(files.join(directory, PACKAGE_JSON_FILE));
  return pipe(text, Option.flatMap(decodePackageJson));
});

const isPrivate = (directory: string): Effect.Effect<boolean, never, RepositoryFiles> =>
  Effect.map(
    manifestAt(directory),
    Option.exists((manifest) => manifest.private === true),
  );

export const bundledDirectoriesOf = Effect.fn(function* bundledDirectoriesOf(
  root: string,
  directory: string,
) {
  if (yield* isPrivate(directory)) {
    return [];
  }
  const files = yield* RepositoryFiles;
  const tracked = yield* files.trackedFiles(root, [`:(glob)*/**/${PACKAGE_JSON_FILE}`]);
  return yield* pipe(
    tracked,
    Arr.map((manifest) => files.dirname(files.join(root, manifest))),
    Effect.filter(isPrivate),
  );
});

export const publicEntryCheckIn = Effect.fn(function* publicEntryCheckIn(
  directory: string,
  bundled: readonly string[],
) {
  const files = yield* RepositoryFiles;
  const manifest = yield* manifestAt(directory);
  const entries = pipe(
    manifest,
    Option.map((found) => publicEntryFilesOf(found, (target) => files.join(directory, target))),
    Option.getOrElse((): ReadonlySet<string> => new Set()),
  );
  return publicEntryNamesIn([directory, ...bundled], entries);
});
