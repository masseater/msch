import { decodePackageJson } from "@r_masseater/node-repo/kestrion/npm";
import type { SourceCheck } from "@r_masseater/repo-kit/project";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Effect, Option, pipe } from "effect";

import { publicEntryFilesOf } from "./public-entry-files.ts";
import { publicEntryNamesIn } from "./public-entry-names.ts";

/** @hime5 msch.public-entry-check.manifest */
const MANIFEST = "package.json";

export const publicEntryCheckIn = Effect.fn(function* publicEntryCheckIn(directory: string) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(files.join(directory, MANIFEST));
  const entries = pipe(
    text,
    Option.flatMap(decodePackageJson),
    Option.map((manifest) =>
      publicEntryFilesOf(manifest, (target) => files.join(directory, target)),
    ),
    Option.getOrElse((): ReadonlySet<string> => new Set()),
  );
  const check: SourceCheck = publicEntryNamesIn(directory, entries);
  return check;
});
