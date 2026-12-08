import { SEPARATOR, isWithin, relativeTo } from "@r_masseater/path-kit";
import { Array as Arr, Option, String as Str, pipe } from "effect";

import {
  LOCK_FILE,
  MANIFEST_FILE,
  WORKSPACE_CACHE,
  closureOf,
  directoryOf,
  isLocal,
} from "./cargo-metadata.ts";
import type { CargoMetadata, CargoPackage, CargoWorkspace } from "./cargo-metadata.ts";
import { manifestFor } from "./root-manifest.ts";

/**
 * Prefix that turns a task input glob into an exclusion.
 * @hime5 msch.cargo-inputs.negation
 */
const NEGATION = "!";

/**
 * Glob suffix matching everything beneath a directory.
 * @hime5 msch.cargo-inputs.contents
 */
const CONTENTS = "/**";

/**
 * Glob prefix matching a name at any depth below a directory.
 * @hime5 msch.cargo-inputs.anywhere
 */
const ANYWHERE = "**/";

/**
 * Cache folder where the dependency closure of each Rust owner is written so the task cache notices
 * changes to it.
 * @hime5 msch.cargo-inputs.closure-directory
 */
const CLOSURE_DIRECTORY = "node_modules/.cache/msch/cargo-inputs";

/**
 * Extension given to each written dependency closure file.
 * @hime5 msch.cargo-inputs.closure-suffix
 */
const CLOSURE_SUFFIX = ".lock";

/**
 * File slug used for the closure of the repository root, whose relative owner path is empty.
 * @hime5 msch.cargo-inputs.root-slug
 */
const ROOT_SLUG = "root";

/**
 * Replacement for path separators when an owner directory becomes a closure file name.
 * @hime5 msch.cargo-inputs.slug-separator
 */
const SLUG_SEPARATOR = "__";

/**
 * Newline joining the entries of a closure file.
 * @hime5 msch.cargo-inputs.line
 */
const LINE = "\n";

/**
 * Toolchain and Cargo configuration files that change every Rust build, so every owner reads them.
 * @hime5 msch.cargo-inputs.workspace-files
 */
const WORKSPACE_FILES = ["rust-toolchain.toml", ".cargo/**"] as const;

/**
 * Build output and installed package folders excluded from each walked crate directory.
 * @hime5 msch.cargo-inputs.generated
 */
const GENERATED = ["node_modules", "dist"] as const;

/** A task input entry: a glob resolved from the workspace root or the automatic tracking marker. */
export type CargoInput =
  | { readonly pattern: string; readonly base: "workspace" }
  | { readonly auto: true };

/**
 * Task inputs computed for one Rust owner, together with the closure file and the text written into
 * it.
 */
export interface DerivedInputs {
  readonly inputs: readonly CargoInput[];
  readonly closureFile: string;
  readonly closure: string;
}

/**
 * What deriving inputs needs: the Cargo workspace, the owner directory and the extra globs it
 * declares.
 */
export interface CargoInputRequest {
  readonly workspace: CargoWorkspace;
  readonly directory: string;
  readonly extras: readonly string[];
}

/** Wraps a glob as an input resolved from the workspace root. */
const workspaceInput = (pattern: string): CargoInput => ({ pattern, base: "workspace" });

/**
 * Files the derivation itself reads or writes, excluded from inputs so that deriving them does not
 * invalidate the cache.
 * @hime5 msch.cargo-inputs.derivation-reads
 */
export const DERIVATION_READS: readonly CargoInput[] = pipe(
  [LOCK_FILE, MANIFEST_FILE, WORKSPACE_CACHE, `${CLOSURE_DIRECTORY}${CONTENTS}`],
  Arr.map((file) => workspaceInput(`${NEGATION}${file}`)),
);

/** Strips the recursive suffix so a glob names its directory. */
const withoutContents = Str.replace(CONTENTS, "");

/** Turns an owner directory into a flat file name, using the root slug for the repository root. */
const slugOf = (owner: string): string =>
  Option.match(Option.liftPredicate(owner, Str.isNonEmpty), {
    onNone: () => ROOT_SLUG,
    onSome: Str.replaceAll(SEPARATOR, SLUG_SEPARATOR),
  });

/**
 * Workspace members whose manifests sit inside the owner directory, the roots of its dependency
 * closure.
 */
const ownedRoots = (metadata: CargoMetadata, owner: string): readonly string[] => {
  const relative = relativeTo(metadata.workspace_root);
  const owned = new Set(
    pipe(
      metadata.packages,
      Arr.filter((entry) =>
        pipe(relative(directoryOf(entry.manifest_path)), Option.exists(isWithin(owner))),
      ),
      Arr.map((entry) => entry.id),
    ),
  );
  return pipe(
    metadata.workspace_members,
    Arr.filter((id) => owned.has(id)),
  );
};

/**
 * Rebases an extra glob declared by an owner onto that owner's directory, keeping a leading
 * exclusion.
 */
const scopedExtra =
  (owner: string) =>
  (extra: string): string => {
    if (Str.startsWith(NEGATION)(extra)) {
      return `${NEGATION}${owner}${SEPARATOR}${Str.slice(NEGATION.length)(extra)}`;
    }
    return `${owner}${SEPARATOR}${extra}`;
  };

/**
 * Ignored patterns of the workspace that fall inside walked crate directories and are not reopened
 * by a kept extra.
 */
const excludedFrom = (
  workspace: CargoWorkspace,
  walked: readonly string[],
  kept: readonly string[],
): readonly CargoInput[] =>
  pipe(
    workspace.ignored,
    Arr.filter(({ pattern }) => {
      const covered = withoutContents(Str.slice(NEGATION.length)(pattern));
      const applies = pipe(
        walked,
        Arr.some((dir) => isWithin(dir)(covered)),
      );
      return applies && !pipe(kept, Arr.some(isWithin(covered)));
    }),
  );

/** Exclusions for build output and installed packages under every walked crate directory. */
const generatedIn = (walked: readonly string[]): readonly string[] =>
  pipe(
    walked,
    Arr.flatMap((dir) =>
      pipe(
        GENERATED,
        Arr.map((name) => `${NEGATION}${dir}${SEPARATOR}${ANYWHERE}${name}${CONTENTS}`),
      ),
    ),
  );

/** Package ids from registries or git in a closure, which pin the versions a build depends on. */
const externalIds = (closure: readonly CargoPackage[]): readonly string[] =>
  pipe(
    closure,
    Arr.filter((entry) => !isLocal(entry)),
    Arr.map((entry) => entry.id),
  );

/**
 * Content of the closure file: sorted external package ids followed by the manifest trimmed to the
 * closure.
 */
const closureText = (manifest: string, closure: readonly CargoPackage[]): string => {
  const names = pipe(
    closure,
    Arr.map((entry) => entry.name),
  );
  return Arr.join(
    [...Arr.sort(externalIds(closure), Str.Order), manifestFor(names)(manifest)],
    LINE,
  );
};

/**
 * Derives the task inputs of a Rust owner from its local dependency closure so caching tracks every
 * crate it builds.
 * @internal
 */
export const cargoInputsOf = ({
  workspace,
  directory,
  extras,
}: CargoInputRequest): DerivedInputs => {
  const { metadata } = workspace;
  const relative = relativeTo(metadata.workspace_root);
  const owner = Option.getOrElse(relative(directory), () => "");
  const closure = closureOf(metadata)(ownedRoots(metadata, owner));
  const walked = Arr.sort(
    pipe(
      closure,
      Arr.filter(isLocal),
      Arr.flatMap((entry) => Option.toArray(relative(directoryOf(entry.manifest_path)))),
    ),
    Str.Order,
  );
  const added = pipe(extras, Arr.map(scopedExtra(owner)));
  const kept = pipe(
    added,
    Arr.filter((extra) => !Str.startsWith(NEGATION)(extra)),
    Arr.map(withoutContents),
  );
  const closureFile = `${CLOSURE_DIRECTORY}${SEPARATOR}${slugOf(owner)}${CLOSURE_SUFFIX}`;
  return {
    inputs: [
      ...pipe(
        walked,
        Arr.map((dir) => workspaceInput(`${dir}${CONTENTS}`)),
      ),
      workspaceInput(closureFile),
      ...pipe(WORKSPACE_FILES, Arr.map(workspaceInput)),
      ...excludedFrom(workspace, walked, kept),
      ...pipe(generatedIn(walked), Arr.map(workspaceInput)),
      ...pipe(added, Arr.map(workspaceInput)),
    ],
    closureFile,
    closure: closureText(workspace.manifest, closure),
  };
};
