import { PACKAGE_JSON_FILE } from "@r_masseater/node-repo/kestrion";
import { decodePackageJson } from "@r_masseater/node-repo/kestrion/npm";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Schema, pipe } from "effect";

import { entriesOf, PackEntry, publicEntriesOf } from "#/shared/package/index.ts";
import type { EntryManifest, PackEntrySource } from "#/shared/package/index.ts";
import { literalOf, nestedValues } from "#/shared/workspace/index.ts";

/**
 * Path of the pack entry setting inside a workspace's vite config.
 * @hime5 msch.workspace-public-entries.pack-entry
 */
const PACK_ENTRY = ["pack", "entry"] as const;

/** Reads the pack entry setting when it has a shape the reader knows. */
const decodePackEntry = Schema.decodeUnknownOption(PackEntry);

/** Lists the entry sources that a vite config hands to the bundler. */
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

/** How to resolve paths of a workspace and which pack entries it declares. */
interface EntryFilesRequest {
  readonly join: (target: string) => string;
  readonly packEntries: readonly PackEntrySource[];
}

/**
 * Lists the source files behind the public entries of a manifest, resolved inside its workspace.
 */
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

/**
 * Reads the public entry files of a workspace from its package.json and pack config, the files
 * whose exports other packages may use.
 */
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
