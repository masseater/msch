import { exportEntriesOf, targetsIn } from "@r_masseater/node-repo/kestrion";
import type { PackageJson } from "@r_masseater/node-repo/kestrion";
import { Array as Arr, pipe } from "effect";

export const publicEntryFilesOf = (
  { exports }: Readonly<Pick<PackageJson, "exports">>,
  absolute: (target: string) => string,
): ReadonlySet<string> =>
  new Set(
    pipe(
      exportEntriesOf(exports),
      Arr.flatMap(([, held]) => targetsIn(held)),
      Arr.map(absolute),
    ),
  );
