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

/** @hime5 msch.cargo-inputs.negation Prefix that turns a task input glob into an exclusion. */
const NEGATION = "!";

/** @hime5 msch.cargo-inputs.contents Glob suffix matching everything beneath a directory. */
const CONTENTS = "/**";

/** @hime5 msch.cargo-inputs.anywhere Glob prefix matching a name at any depth below a directory. */
const ANYWHERE = "**/";

/** @hime5 msch.cargo-inputs.closure-directory Cache folder where the dependency closure of each Rust owner is written so the task cache notices changes to it. */
const CLOSURE_DIRECTORY = "node_modules/.cache/msch/cargo-inputs";

/** @hime5 msch.cargo-inputs.closure-suffix Extension given to each written dependency closure file. */
const CLOSURE_SUFFIX = ".lock";

/** @hime5 msch.cargo-inputs.root-slug File slug used for the closure of the repository root, whose relative owner path is empty. */
const ROOT_SLUG = "root";

/** @hime5 msch.cargo-inputs.slug-separator Replacement for path separators when an owner directory becomes a closure file name. */
const SLUG_SEPARATOR = "__";

/** @hime5 msch.cargo-inputs.line Newline joining the entries of a closure file. */
const LINE = "\n";

/** @hime5 msch.cargo-inputs.workspace-files Toolchain and Cargo configuration files that change every Rust build, so every owner reads them. */
const WORKSPACE_FILES = ["rust-toolchain.toml", ".cargo/**"] as const;

/** @hime5 msch.cargo-inputs.generated Build output and installed package folders excluded from each walked crate directory. */
const GENERATED = ["node_modules", "dist"] as const;

/** @hime5 msch.cargo-inputs.script-sources JavaScript and TypeScript sources excluded from each walked crate directory, since Cargo never reads them and a crate directory is often also a Node workspace. */
const SCRIPT_SOURCES = ["ts", "tsx", "mts", "cts", "js", "jsx", "mjs", "cjs"] as const;

/** @hime5 msch.cargo-inputs.workspace-documents Files a Node workspace keeps at its root that Cargo never reads, excluded when a crate directory is also that workspace. */
const WORKSPACE_DOCUMENTS = ["AGENTS.md", "tsconfig*.json"] as const;

export type CargoInput =
  | { readonly pattern: string; readonly base: "workspace" }
  | { readonly auto: true };

export interface DerivedInputs {
  readonly inputs: readonly CargoInput[];
  readonly closureFile: string;
  readonly closure: string;
}

export interface CargoInputRequest {
  readonly workspace: CargoWorkspace;
  readonly directory: string;
  readonly extras: readonly string[];
}

const workspaceInput = (pattern: string): CargoInput => ({ pattern, base: "workspace" });

/** @hime5 msch.cargo-inputs.derivation-reads Files the derivation itself reads or writes, excluded from inputs so that deriving them does not invalidate the cache. */
export const DERIVATION_READS: readonly CargoInput[] = pipe(
  [LOCK_FILE, MANIFEST_FILE, WORKSPACE_CACHE, `${CLOSURE_DIRECTORY}${CONTENTS}`],
  Arr.map((file) => workspaceInput(`${NEGATION}${file}`)),
);

const withoutContents = Str.replace(CONTENTS, "");

const slugOf = (owner: string): string =>
  Option.match(Option.liftPredicate(owner, Str.isNonEmpty), {
    onNone: () => ROOT_SLUG,
    onSome: Str.replaceAll(SEPARATOR, SLUG_SEPARATOR),
  });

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

const scopedExtra =
  (owner: string) =>
  (extra: string): string => {
    if (Str.startsWith(NEGATION)(extra)) {
      return `${NEGATION}${owner}${SEPARATOR}${Str.slice(NEGATION.length)(extra)}`;
    }
    return `${owner}${SEPARATOR}${extra}`;
  };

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

const notCrateFilesIn = (dir: string): readonly string[] => [
  ...pipe(
    GENERATED,
    Arr.map((name) => `${NEGATION}${dir}${SEPARATOR}${ANYWHERE}${name}${CONTENTS}`),
  ),
  ...pipe(
    SCRIPT_SOURCES,
    Arr.map((extension) => `${NEGATION}${dir}${SEPARATOR}${ANYWHERE}*.${extension}`),
  ),
  ...pipe(
    WORKSPACE_DOCUMENTS,
    Arr.map((name) => `${NEGATION}${dir}${SEPARATOR}${name}`),
  ),
];

const notCrateFilesOf = (walked: readonly string[]): readonly string[] =>
  pipe(walked, Arr.flatMap(notCrateFilesIn));

const externalIds = (closure: readonly CargoPackage[]): readonly string[] =>
  pipe(
    closure,
    Arr.filter((entry) => !isLocal(entry)),
    Arr.map((entry) => entry.id),
  );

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

/** @internal */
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
      ...pipe(notCrateFilesOf(walked), Arr.map(workspaceInput)),
      ...pipe(added, Arr.map(workspaceInput)),
    ],
    closureFile,
    closure: closureText(workspace.manifest, closure),
  };
};
