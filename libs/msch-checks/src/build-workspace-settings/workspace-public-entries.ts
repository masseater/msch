import { PACKAGE_JSON_FILE } from "@r_masseater/glossary";
import { decodePackEntry, entriesOf, publicEntriesOf } from "@r_masseater/msch-workspace/package";
import { literalOf, nestedValues } from "@r_masseater/msch-workspace/workspace";
import { decodePackageJson } from "@r_masseater/pnpm-files/npm";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, pipe } from "effect";

type EntryManifest = Parameters<typeof publicEntriesOf>[0]["manifest"];
type PackEntrySource = ReturnType<typeof entriesOf>[number];

/** @hime5 msch.workspace-public-entries.pack-entry */
const PACK_ENTRY: readonly [string, string] = ["pack", "entry"];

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

/** @hime5 msch.workspace-public-entries.entry-files-request */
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

export const publicEntryFiles = Effect.fn(function* publicEntryFiles(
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
