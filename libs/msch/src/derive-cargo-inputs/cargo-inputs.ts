import { isWithin, relativeTo } from "@r_masseater/quinvaro";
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

/** @hime5 msch.cargo-inputs.separator */
const SEPARATOR = "/";

/** @hime5 msch.cargo-inputs.negation */
const NEGATION = "!";

/** @hime5 msch.cargo-inputs.contents */
const CONTENTS = "/**";

/** @hime5 msch.cargo-inputs.anywhere */
const ANYWHERE = "**/";

/** @hime5 msch.cargo-inputs.closure-directory */
const CLOSURE_DIRECTORY = "node_modules/.cache/msch/cargo-inputs";

/** @hime5 msch.cargo-inputs.closure-suffix */
const CLOSURE_SUFFIX = ".lock";

/** @hime5 msch.cargo-inputs.root-slug */
const ROOT_SLUG = "root";

/** @hime5 msch.cargo-inputs.slug-separator */
const SLUG_SEPARATOR = "__";

/** @hime5 msch.cargo-inputs.line */
const LINE = "\n";

/** @hime5 msch.cargo-inputs.workspace-files */
const WORKSPACE_FILES = ["rust-toolchain.toml", ".cargo/**"] as const;

/** @hime5 msch.cargo-inputs.generated */
const GENERATED = ["node_modules", "dist"] as const;

/** @hime5 msch.cargo-inputs.script-sources */
const SCRIPT_SOURCES = ["ts", "tsx", "mts", "cts", "js", "jsx", "mjs", "cjs"] as const;

/** @hime5 msch.cargo-inputs.workspace-documents */
const WORKSPACE_DOCUMENTS = ["AGENTS.md", "tsconfig*.json"] as const;

/** @hime5 msch.cargo-inputs.cargo-input */
export type CargoInput =
  | { readonly pattern: string; readonly base: "workspace" }
  | { readonly auto: true };

/** @hime5 msch.cargo-inputs.derived-inputs */
export interface DerivedInputs {
  readonly inputs: readonly CargoInput[];
  readonly closureFile: string;
  readonly closure: string;
}

/** @hime5 msch.cargo-inputs.cargo-input-request */
export interface CargoInputRequest {
  readonly workspace: CargoWorkspace;
  readonly directory: string;
  readonly extras: readonly string[];
}

const workspaceInput = (pattern: string): CargoInput => ({ pattern, base: "workspace" });

/** @hime5 msch.cargo-inputs.derivation-reads */
export const DERIVATION_READS: readonly CargoInput[] = pipe(
  [LOCK_FILE, MANIFEST_FILE, WORKSPACE_CACHE, `${CLOSURE_DIRECTORY}${CONTENTS}`],
  Arr.map((file) => workspaceInput(`${NEGATION}${file}`)),
);

export const derivationReads = (): typeof DERIVATION_READS => DERIVATION_READS;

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
