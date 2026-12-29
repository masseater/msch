import { publicEntriesOf } from "@r_masseater/pnpm-files";
import { Array as Arr, pipe } from "effect";

type PackageJson = Parameters<typeof publicEntriesOf>[0];

export const publicEntryFilesOf = (
  manifest: Pick<PackageJson, "exports">,
  absolute: (target: string) => string,
): ReadonlySet<string> =>
  new Set(
    pipe(
      publicEntriesOf(manifest),
      Arr.flatMap(({ targets }) => targets),
      Arr.map(({ file }) => absolute(file)),
    ),
  );
