import { binEntriesOf, publicEntriesOf } from "@r_masseater/pnpm-files";
import { readManifest } from "@r_masseater/repo-kit/package-dependencies";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, pipe } from "effect";

import { workspaceConfigOf } from "#/workspace/workspace-config-source.ts";

import { nodeScriptsIn } from "./launched-programs.ts";

const entriesNamedBy = Effect.fn(function* entriesNamedBy(root: string, directory: string) {
  const files = yield* RepositoryFiles;
  const manifest = yield* readManifest(files.join(root, directory));
  return pipe(
    Option.toArray(manifest),
    Arr.flatMap((read) => [
      ...pipe(
        binEntriesOf(read),
        Arr.map(([, target]) => target),
      ),
      ...pipe(
        publicEntriesOf(read),
        Arr.flatMap(({ targets }) => targets),
        Arr.map(({ file }) => file),
      ),
    ]),
    Arr.map((target) => files.join(directory, target)),
  );
});

export const taskEntries = Effect.fn(function* taskEntries(root: string, directory: string) {
  const files = yield* RepositoryFiles;
  const config = yield* workspaceConfigOf(root, directory);
  const named = yield* entriesNamedBy(root, directory);
  return pipe(
    Option.toArray(config),
    Arr.flatMap(({ program }) => nodeScriptsIn(program)),
    Arr.map((script) => files.join(directory, script)),
    Arr.difference(named),
  );
});
