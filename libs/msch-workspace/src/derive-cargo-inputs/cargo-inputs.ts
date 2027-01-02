import { AGENTS_FILE, NODE_MODULES_DIRECTORY, SCRIPT_EXTENSIONS } from "@r_masseater/glossary";
import { RUST_TOOLCHAIN_FILE } from "@r_masseater/msch-vocabulary";
import { ancestors, isWithin, join, relativeTo } from "@r_masseater/quinvaro";
import { matcher } from "@r_masseater/quinvaro/glob";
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
import { manifestFor } from "./manifest-for.ts";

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

/** @hime5 msch.cargo-inputs.dot-width */
const DOT_WIDTH = 1;

/** @hime5 msch.cargo-inputs.settings-files */
const SETTINGS_FILES: readonly string[] = [
  RUST_TOOLCHAIN_FILE,
  "rust-toolchain",
  ".cargo/**",
  "clippy.toml",
  ".clippy.toml",
  "rustfmt.toml",
  ".rustfmt.toml",
];

/** @hime5 msch.cargo-inputs.runner-settings */
const RUNNER_SETTINGS = ".config/nextest.toml";

/** @hime5 msch.cargo-inputs.generated */
const GENERATED: readonly string[] = [NODE_MODULES_DIRECTORY, "dist"];

/** @hime5 msch.cargo-inputs.script-sources */
const SCRIPT_SOURCES: readonly string[] = pipe(
  SCRIPT_EXTENSIONS,
  Arr.map((ext) => Str.slice(DOT_WIDTH)(ext)),
);

/** @hime5 msch.cargo-inputs.workspace-documents */
const WORKSPACE_DOCUMENTS: readonly string[] = [AGENTS_FILE, "tsconfig*.json"];

/** @hime5 msch.cargo-inputs.pattern */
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
  readonly requested: readonly string[];
}

type Additions = Pick<CargoInputRequest, "extras" | "requested">;

const workspaceInput = (pattern: string): CargoInput => ({ pattern, base: "workspace" });

/** @hime5 msch.cargo-inputs.build-output */
const BUILD_OUTPUT = "target";

/** @hime5 msch.cargo-inputs.top */
const TOP = "";

export const everyReadOutside = (cargoRoot: string): readonly CargoInput[] => {
  const output = join(cargoRoot)(BUILD_OUTPUT);
  return [{ auto: true }, workspaceInput(`${NEGATION}${output}${CONTENTS}`)];
};

/** @hime5 msch.cargo-inputs.every-read */
export const EVERY_READ = everyReadOutside(TOP);

/** @hime5 msch-workspace.cargo-inputs.derivation-reads */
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

const ownerOf = (metadata: CargoMetadata, directory: string): string =>
  Option.getOrElse(relativeTo(metadata.workspace_root)(directory), () => "");

const ownedMembers = (metadata: CargoMetadata, owner: string): readonly CargoPackage[] => {
  const relative = relativeTo(metadata.workspace_root);
  const members = new Set(metadata.workspace_members);
  return pipe(
    metadata.packages,
    Arr.filter(
      (entry) =>
        members.has(entry.id) &&
        pipe(relative(directoryOf(entry.manifest_path)), Option.exists(isWithin(owner))),
    ),
  );
};

/** @internal */
export const crateNamesOf = (
  { metadata }: Pick<CargoWorkspace, "metadata">,
  directory: string,
): readonly string[] => {
  const names = pipe(
    ownedMembers(metadata, ownerOf(metadata, directory)),
    Arr.map((entry) => entry.name),
  );
  return Arr.sort(names, Str.Order);
};

export const scopedExtra =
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

const hidesNoneOf =
  (requested: readonly string[]) =>
  (exclusion: string): boolean => {
    const isHidden = matcher([Str.slice(NEGATION.length)(exclusion)]);
    return !pipe(requested, Arr.some(isHidden));
  };

const notCrateFilesOf = (
  walked: readonly string[],
  requested: readonly string[],
): readonly string[] =>
  pipe(walked, Arr.flatMap(notCrateFilesIn), Arr.filter(hidesNoneOf(requested)));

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

const crateDirectories = (
  { workspace_root }: CargoMetadata,
  closure: readonly CargoPackage[],
): Option.Option<readonly string[]> => {
  const relative = relativeTo(workspace_root);
  const directories = pipe(
    closure,
    Arr.filter(isLocal),
    Arr.map((entry) => relative(directoryOf(entry.manifest_path))),
  );
  return Option.all(directories).pipe(
    Option.filter((found) => Arr.isReadonlyArrayNonEmpty(found)),
    Option.map((found) => Arr.sort(found, Str.Order)),
  );
};

const settingsFor = (walked: readonly string[]): readonly string[] =>
  pipe(
    walked,
    Arr.flatMap(ancestors),
    Arr.dedupe,
    Arr.flatMap((above) => pipe(SETTINGS_FILES, Arr.map(join(above)))),
    Arr.append(RUNNER_SETTINGS),
  );

const namedInputs =
  (workspace: CargoWorkspace, closureFile: string, { extras, requested }: Additions) =>
  (walked: readonly string[]): readonly CargoInput[] => {
    const kept = pipe(
      extras,
      Arr.filter((extra) => !Str.startsWith(NEGATION)(extra)),
      Arr.map(withoutContents),
    );
    return [
      ...pipe(
        walked,
        Arr.map((dir) => workspaceInput(`${dir}${CONTENTS}`)),
      ),
      workspaceInput(closureFile),
      ...pipe(settingsFor(walked), Arr.map(workspaceInput)),
      ...excludedFrom(workspace, walked, kept),
      ...pipe(notCrateFilesOf(walked, requested), Arr.map(workspaceInput)),
      ...pipe(extras, Arr.map(workspaceInput)),
    ];
  };

/** @internal */
export const cargoInputsOf = ({
  workspace,
  directory,
  extras,
  requested,
}: CargoInputRequest): DerivedInputs => {
  const { metadata } = workspace;
  const owner = ownerOf(metadata, directory);
  const roots = pipe(
    ownedMembers(metadata, owner),
    Arr.map((entry) => entry.id),
  );
  const closure = closureOf(metadata)(roots);
  const closureFile = `${CLOSURE_DIRECTORY}${SEPARATOR}${slugOf(owner)}${CLOSURE_SUFFIX}`;
  const additions = { extras: pipe(extras, Arr.map(scopedExtra(owner))), requested };
  return {
    inputs: Option.match(crateDirectories(metadata, closure), {
      onNone: () => EVERY_READ,
      onSome: namedInputs(workspace, closureFile, additions),
    }),
    closureFile,
    closure: closureText(workspace.manifest, closure),
  };
};
