import { Array as Arr, Option, pipe, Record as Rec, String as Str } from "effect";

import type { VersionedPackageJson } from "#/publish-workspace/manifest.ts";

/** @hime5 msch.workspace-dependencies.workspace-protocol */
const WORKSPACE_PROTOCOL = "workspace:";

/** @internal */
export const workspaceDependencies = (manifest: VersionedPackageJson): readonly string[] =>
  pipe(
    [manifest.dependencies, manifest.peerDependencies],
    Arr.flatMap((section) =>
      pipe(
        Option.fromUndefinedOr(section),
        Option.map((entries) =>
          pipe(entries, Rec.filter(Str.startsWith(WORKSPACE_PROTOCOL)), Rec.keys),
        ),
        Option.getOrElse((): readonly string[] => []),
      ),
    ),
    Arr.dedupe,
  );
