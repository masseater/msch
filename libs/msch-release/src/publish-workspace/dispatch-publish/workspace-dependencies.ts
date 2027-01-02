import { SPECIFIER_PROTOCOL } from "@r_masseater/msch-vocabulary";
import { Array as Arr, Option, pipe, Record as Rec, String as Str } from "effect";

import type { VersionedPackageJson } from "#/publish-workspace/manifest.ts";

/** @internal */
export const workspaceDependencies = (manifest: VersionedPackageJson): readonly string[] =>
  pipe(
    [manifest.dependencies, manifest.peerDependencies],
    Arr.flatMap((section) =>
      pipe(
        Option.fromUndefinedOr(section),
        Option.map((entries) =>
          pipe(entries, Rec.filter(Str.startsWith(SPECIFIER_PROTOCOL.workspace)), Rec.keys),
        ),
        Option.getOrElse((): readonly string[] => []),
      ),
    ),
    Arr.dedupe,
  );
