import { toPosix } from "@r_masseater/path-kit";
import { Array as Arr, Record as Rec, Schema, String as Str, pipe } from "effect";

import { reachable } from "#/shared/lib/reachable.ts";

/**
 * Cargo lock file whose changes affect a crate's build.
 * @hime5 msch.cargo-metadata.lock-file
 */
export const LOCK_FILE = "Cargo.lock";

/**
 * Cargo manifest name.
 * @hime5 msch.cargo-metadata.manifest-file
 */
export const MANIFEST_FILE = "Cargo.toml";

/**
 * Where the described Cargo workspace is cached between runs.
 * @hime5 msch.cargo-metadata.workspace-cache
 */
export const WORKSPACE_CACHE = "node_modules/.cache/msch/cargo-workspace.json";

/**
 * Matches the final path segment so it can be cut off to get a directory.
 * @hime5 msch.cargo-metadata.last-segment
 */
const LAST_SEGMENT = /\/[^/]*$/u;

/** Ignore pattern for a directory, relative to the workspace. */
const IgnoredDirectory = Schema.Struct({
  pattern: Schema.String,
  base: Schema.Literal("workspace"),
});

/**
 * One package cargo metadata lists, with its manifest path and source, which is null for local
 * crates.
 */
const CargoPackageSchema = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  manifest_path: Schema.String,
  source: Schema.NullOr(Schema.String),
});

/** Resolved dependency graph node with the package ids it depends on. */
const CargoNode = Schema.Struct({
  id: Schema.String,
  deps: Schema.Array(Schema.Struct({ pkg: Schema.String })),
});

/** Part of cargo metadata output needed to find the crates a directory depends on. */
export const CargoMetadataSchema = Schema.Struct({
  packages: Schema.Array(CargoPackageSchema),
  resolve: Schema.Struct({ nodes: Schema.Array(CargoNode) }),
  workspace_members: Schema.Array(Schema.String),
  workspace_root: Schema.String,
});

/** Cargo metadata together with the root manifest text. */
export const CargoSourceSchema = Schema.Struct({
  metadata: CargoMetadataSchema,
  manifest: Schema.String,
});

/** Cached workspace description, adding the directories ignored as task inputs. */
export const CargoWorkspaceSchema = Schema.Struct({
  ...CargoSourceSchema.fields,
  ignored: Schema.Array(IgnoredDirectory),
});

/** Decoded cargo metadata. */
export type CargoMetadata = typeof CargoMetadataSchema.Type;

/** Decoded metadata with its root manifest text. */
export type CargoSource = typeof CargoSourceSchema.Type;

/** Decoded cached workspace description. */
export type CargoWorkspace = typeof CargoWorkspaceSchema.Type;

/** Decoded package entry of cargo metadata. */
export type CargoPackage = typeof CargoPackageSchema.Type;

/** Gives the directory of a file as a POSIX path. */
export const directoryOf = (file: string): string =>
  pipe(toPosix(file), Str.replace(LAST_SEGMENT, ""));

/** Tells whether a package is a crate of the workspace rather than from a registry. */
export const isLocal = (entry: CargoPackage): boolean => entry.source === null;

/** Gives every package reachable from the given roots in the resolved dependency graph. */
export const closureOf =
  (metadata: CargoMetadata) =>
  (roots: readonly string[]): readonly CargoPackage[] => {
    const edges = Rec.fromEntries(
      pipe(
        metadata.resolve.nodes,
        Arr.map(
          (node) =>
            [
              node.id,
              pipe(
                node.deps,
                Arr.map(({ pkg }) => pkg),
              ),
            ] as const,
        ),
      ),
    );
    const ids = new Set(reachable(edges, roots));
    return pipe(
      metadata.packages,
      Arr.filter((entry) => ids.has(entry.id)),
    );
  };
