import { DEPENDENCY_SECTION } from "@r_masseater/glossary";
import { scopeOfName } from "@r_masseater/msch-workspace/registries";
import { namesIn } from "@r_masseater/pnpm-files";
import type { optionalPeerNames } from "@r_masseater/pnpm-files";
import { Array as Arr, Option, pipe } from "effect";

type PackageJson = Parameters<typeof optionalPeerNames>[0];

const DECLARED = [
  DEPENDENCY_SECTION.dependencies,
  DEPENDENCY_SECTION.devDependencies,
  DEPENDENCY_SECTION.peerDependencies,
] as const;

/** @internal */
export const scopesOf = (manifest: PackageJson): readonly string[] =>
  pipe(
    [...Option.toArray(Option.fromUndefinedOr(manifest.name)), ...namesIn(manifest, DECLARED)],
    Arr.flatMap((name) => Option.toArray(scopeOfName(name))),
    Arr.dedupe,
  );
