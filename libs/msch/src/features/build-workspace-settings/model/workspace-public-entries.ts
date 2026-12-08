import { PACKAGE_JSON_FILE } from "@r_masseater/node-repo/kestrion";
import { decodePackageJson } from "@r_masseater/node-repo/kestrion/npm";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Schema, pipe } from "effect";

import { entriesOf, PackEntry, publicEntriesOf } from "#/shared/package/index.ts";
import type { EntryManifest, PackEntrySource } from "#/shared/package/index.ts";
import { literalOf, nestedValues } from "#/shared/workspace/index.ts";

/** @hime5 msch.workspace-public-entries.pack-entry Path of the pack entry setting inside a workspace's vite config. */
const PACK_ENTRY = ["pack", "entry"] as const;

const decodePackEntry = Schema.decodeUnknownOption(PackEntry);

const packEntriesIn = (program: unknown): readonly PackEntrySource[] =>
  pipe(
    nestedValues(PACK_ENTRY)(program),
    Arr.flatMap((node) =>
      pipe(
        literalOf(node),
        Option.flatMap(decodePackEntry),
        Option.toArray,
        Arr.flatMap(entriesOf),
      ),
    ),
  );

interface EntryFilesRequest {
  readonly join: (target: string) => string;
  readonly packEntries: readonly PackEntrySource[];
}

const entryFilesOf =
  ({ join, packEntries }: EntryFilesRequest) =>
  (manifest: EntryManifest): readonly string[] => {
    const joined = pipe(
      packEntries,
      Arr.map((entry) => ({ name: entry.name, source: join(entry.source) })),
    );
    return pipe(
      publicEntriesOf({ manifest, join, packEntries: joined }),
      Arr.map(({ source }) => source),
      Arr.dedupe,
    );
  };

export const publicEntryFiles = Effect.fn("publicEntryFiles")(function* publicEntryFiles(
  root: string,
  directory: string,
  config: Option.Option<unknown>,
) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(files.join(root, directory, PACKAGE_JSON_FILE));
  const packEntries = pipe(
    config,
    Option.map(packEntriesIn),
    Option.getOrElse(() => []),
  );
  const join = (target: string): string => files.join(directory, target);
  return pipe(
    text,
    Option.flatMap(decodePackageJson),
    Option.map(entryFilesOf({ join, packEntries })),
    Option.getOrElse((): readonly string[] => []),
  );
});
