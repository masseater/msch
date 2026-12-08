import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Order, Schema, String as Str, pipe } from "effect";

import {
  isScannedText,
  isToolVersions,
  listedFiles,
  presentFiles,
  scanText,
} from "#/shared/lib/scanned-files.ts";
import type { Listed } from "#/shared/lib/scanned-files.ts";
import { positionOf } from "#/shared/lib/text-position.ts";
import { workspaceManifest } from "#/shared/workspace/index.ts";

import { unneededLockfile } from "./lockfiles.ts";

/**
 * Name of the pnpm workspace file, where Cargo management is turned on.
 * @hime5 msch.unneeded-files.workspace-file
 */
const WORKSPACE_FILE = "pnpm-workspace.yaml";

/**
 * Directory pnpm writes Rust toolchains and vendored crates into, which must not be committed.
 * @hime5 msch.unneeded-files.pnpm-directory
 */
const PNPM_DIRECTORY = ".pnpm/";

/**
 * Character between segments of a repository path.
 * @hime5 msch.unneeded-files.separator
 */
const SEPARATOR = "/";

/**
 * Matches Cargo.toml files, whose presence means the repository has Rust crates.
 * @hime5 msch.unneeded-files.cargo-manifest-file
 */
const CARGO_MANIFEST_FILE = /(?:^|\/)Cargo\.toml$/u;

/**
 * Matches Cargo.lock files, of which only those Cargo reads may stay.
 * @hime5 msch.unneeded-files.cargo-lock-file
 */
const CARGO_LOCK_FILE = /(?:^|\/)Cargo\.lock$/u;

/**
 * Matches files inside a .pnpm directory that pnpm install generates.
 * @hime5 msch.unneeded-files.pnpm-output
 */
const PNPM_OUTPUT = /(?:^|\/)\.pnpm\//u;

/**
 * Finds the [workspace] table that makes a Cargo.toml the root of a Cargo workspace.
 * @hime5 msch.unneeded-files.cargo-workspace
 */
const CARGO_WORKSPACE = /^\[workspace\]/mu;

/**
 * Matches the old extensionless .cargo/config, which Cargo warns about next to the TOML one.
 * @hime5 msch.unneeded-files.legacy-cargo-config
 */
const LEGACY_CARGO_CONFIG = /(?:^|\/)\.cargo\/config$/u;

/**
 * Matches .cargo/config.toml, which pnpm install may write.
 * @hime5 msch.unneeded-files.cargo-config-file
 */
const CARGO_CONFIG_FILE = /(?:^|\/)\.cargo\/config\.toml$/u;

/**
 * Opening marker of the section pnpm writes into .cargo/config.toml.
 * @hime5 msch.unneeded-files.pnpm-cargo-start
 */
const PNPM_CARGO_START = /# >>> pnpm-managed cargo sources >>>/u;

/**
 * Whole section pnpm writes into .cargo/config.toml, removed to see whether anything hand-written
 * remains.
 * @hime5 msch.unneeded-files.pnpm-cargo-block
 */
const PNPM_CARGO_BLOCK =
  /# >>> pnpm-managed cargo sources >>>[\s\S]*?# <<< pnpm-managed cargo sources <<<\n?/gu;

/**
 * Commands and CI actions that install a Rust toolchain or fetch crates, which pnpm install already
 * does.
 * @hime5 msch.unneeded-files.setup-patterns
 */
const SETUP_PATTERNS: readonly RegExp[] = [
  /(?<![\w./@-])rustup[ \t]+(?:toolchain[ \t]+install|install|update|default|override[ \t]+set|target[ \t]+add|component[ \t]+add)\b/gu,
  /(?<![\w./@-])cargo[ \t]+(?:vendor|fetch)\b/gu,
  /\buses:\s*["']?(?:dtolnay\/rust-toolchain|actions-rust-lang\/setup-rust-toolchain|actions-rs\/toolchain|moonrepo\/setup-rust)\b/gu,
];

/**
 * Commands that install a Rust tool from crates pnpm does not vendor.
 * @hime5 msch.unneeded-files.install-patterns
 */
const INSTALL_PATTERNS: readonly RegExp[] = [/(?<![\w./@-])cargo[ \t]+b?install\b/gu];

/**
 * Rust entries in a .tool-versions or mise file, which duplicate the toolchain pnpm installs.
 * @hime5 msch.unneeded-files.tool-patterns
 */
const TOOL_PATTERNS: readonly RegExp[] = [
  /^[ \t]*["']?(?:rust|rustup)["']?[ \t]*(?:=|[ \t]+\S)/gmu,
];

/**
 * Offset of a path's beginning, used when it holds no .pnpm directory.
 * @hime5 msch.unneeded-files.start
 */
const START = 0;

/**
 * Count of path segments dropped to get a file's directory.
 * @hime5 msch.unneeded-files.last-segment
 */
const LAST_SEGMENT = 1;

/**
 * Line findings about a whole file are placed on.
 * @hime5 msch.unneeded-files.first-line
 */
const FIRST_LINE = 1;

/**
 * Column findings about a whole file are placed on.
 * @hime5 msch.unneeded-files.first-column
 */
const FIRST_COLUMN = 1;

/**
 * Index of the full matched text in a regular expression match.
 * @hime5 msch.unneeded-files.whole-match
 */
const WHOLE_MATCH = 0;

/**
 * Rule name for files that should be deleted or ignored.
 * @hime5 msch.unneeded-files.file-rule
 */
const FILE_RULE: RuleName = "unneeded-file";

/**
 * Rule name for Rust setup steps that pnpm install makes redundant.
 * @hime5 msch.unneeded-files.setup-rule
 */
const SETUP_RULE: RuleName = "unneeded-setup";

/**
 * Rule name for Rust crates that pnpm is not set up to manage.
 * @hime5 msch.unneeded-files.cargo-rule
 */
const CARGO_RULE: RuleName = "cargo-outside-pnpm";

/** Shape of the cargo section of pnpm-workspace.yaml, which can turn Cargo management on. */
const CargoSettings = Schema.Struct({ enabled: Schema.optionalKey(Schema.Boolean) });

/** Fields of pnpm-workspace.yaml that this check reads. */
const WorkspaceFile = Schema.Struct({ cargo: Schema.optionalKey(CargoSettings) });

/** Reads the cargo settings out of a pnpm workspace file, or nothing when they do not fit. */
const decodeWorkspaceFile = Schema.decodeUnknownOption(WorkspaceFile);

/** Tells whether pnpm-workspace.yaml has pnpm manage Rust crates and the toolchain. */
const cargoEnabled = (manifest: unknown): boolean =>
  pipe(
    decodeWorkspaceFile(manifest),
    Option.flatMap(({ cargo }) => Option.fromUndefinedOr(cargo)),
    Option.flatMap(({ enabled }) => Option.fromUndefinedOr(enabled)),
    Option.getOrElse(() => false),
  );

/** Builds a finding about a whole file under a rule, with a fixed message. */
const problemAtStart =
  (rule: RuleName, message: string) =>
  ({ file }: Listed): Problem => ({
    file,
    line: FIRST_LINE,
    column: FIRST_COLUMN,
    rule,
    message,
  });

/** Reports a lockfile of another package manager, which pnpm never reads. */
const foreignLockfile = problemAtStart(
  FILE_RULE,
  "pnpm-lock.yaml is this repository's lockfile, and pnpm never reads this one. Delete it.",
);

/** Reports a Cargo.lock that Cargo does not read, beside the workspace one pnpm install writes. */
const nestedCargoLock = problemAtStart(
  FILE_RULE,
  "Cargo reads only the Cargo.lock beside the workspace's Cargo.toml, and pnpm install writes that one. Delete this one.",
);

/** Reports an old .cargo/config file that Cargo warns about next to the one pnpm writes. */
const legacyCargoConfig = problemAtStart(
  FILE_RULE,
  "pnpm install writes .cargo/config.toml, and Cargo warns when .cargo/config sits beside it. Move its settings into .cargo/config.toml and delete it.",
);

/** Reports a committed .pnpm directory that pnpm install regenerates. */
const pnpmOutput = problemAtStart(
  FILE_RULE,
  "pnpm install writes .pnpm/ from Cargo.lock and rust-toolchain.toml. Add this .pnpm directory to .gitignore and keep it out of the repository.",
);

/** Reports a committed .cargo/config.toml that holds only what pnpm install writes. */
const pnpmCargoConfig = problemAtStart(
  FILE_RULE,
  "pnpm install writes this .cargo/config.toml, and it holds nothing else. Add /.cargo/config.toml to .gitignore and keep it out of the repository.",
);

/** Reports a .cargo/config.toml that contains nothing beyond pnpm's own section. */
const generatedCargoConfig = (entry: Listed, source: string): readonly Problem[] => {
  if (!CARGO_CONFIG_FILE.test(entry.name) || !PNPM_CARGO_START.test(source)) {
    return [];
  }
  if (Str.isNonEmpty(Str.trim(Str.replaceAll(PNPM_CARGO_BLOCK, "")(source)))) {
    return [];
  }
  return [pnpmCargoConfig(entry)];
};

/** Reports Rust crates in a repository whose pnpm workspace does not manage Cargo. */
const cargoOutsidePnpm = problemAtStart(
  CARGO_RULE,
  `pnpm does not manage these crates. Set \`cargo: { enabled: true }\` in ${WORKSPACE_FILE} so pnpm install fetches the crates and the Rust toolchain.`,
);

/** Builds a finding at a matched setup command, with advice made from the command. */
const setupProblem =
  ({ file }: Listed, source: string, advice: (command: string) => string) =>
  (found: RegExpMatchArray): Problem => ({
    file,
    ...positionOf(source)(found.index ?? WHOLE_MATCH),
    rule: SETUP_RULE,
    message: advice(Str.trim(found[WHOLE_MATCH])),
  });

/** Advice for a toolchain or crate setup step that pnpm install already covers. */
const removeSetup = (command: string): string =>
  `pnpm install already installs the toolchain in rust-toolchain.toml and vendors the crates in Cargo.lock. Remove \`${command}\`.`;

/**
 * Advice for installing a Rust tool from crates.io, suggesting to build it from a vendored
 * workspace.
 */
const buildInstead = (command: string): string =>
  `\`${command}\` fetches crates that pnpm does not vendor. Add the tool as a dependency of a Cargo workspace that pnpm vendors, and build its binary there with \`cargo build -p <crate> --bin <name>\`.`;

/** Picks the setup patterns for a file, adding Rust entries when it is a tool version file. */
const setupPatternsFor = (entry: Listed): readonly RegExp[] => {
  if (isToolVersions(entry)) {
    return [...SETUP_PATTERNS, ...TOOL_PATTERNS];
  }
  return SETUP_PATTERNS;
};

/** Collects every match of several patterns in a text. */
const matchesOf =
  (source: string) =>
  (patterns: readonly RegExp[]): readonly RegExpMatchArray[] =>
    pipe(
      patterns,
      Arr.flatMap((pattern) => Arr.fromIterable(Str.matchAll(pattern)(source))),
    );

/** Reports Rust setup steps, crate installs and generated Cargo config in a scanned text file. */
const setupProblems = (entry: Listed, source: string): readonly Problem[] => {
  const found = matchesOf(source);
  const installs = pipe(
    found(INSTALL_PATTERNS),
    Arr.map(setupProblem(entry, source, buildInstead)),
  );
  return pipe(
    found(setupPatternsFor(entry)),
    Arr.map(setupProblem(entry, source, removeSetup)),
    Arr.appendAll(installs),
    Arr.appendAll(generatedCargoConfig(entry, source)),
  );
};

/** Tells whether a listed file's path fits a pattern. */
const matches =
  (pattern: RegExp) =>
  ({ name }: Listed): boolean =>
    pattern.test(name);

/** Tells whether a listed file is a Cargo.toml. */
const isCargoManifest = matches(CARGO_MANIFEST_FILE);

/** Tells whether a listed file is an old extensionless .cargo/config. */
const isLegacyCargoConfig = matches(LEGACY_CARGO_CONFIG);

/** Tells whether a listed file lies inside a .pnpm directory. */
const isPnpmOutput = matches(PNPM_OUTPUT);

/** Gives the directory part of a repository path. */
const directoryOf = (name: string): string =>
  pipe(Str.split(name, SEPARATOR), Arr.dropRight(LAST_SEGMENT), Arr.join(SEPARATOR));

/**
 * Lists the directories enclosing a directory, from the repository root down, without the directory
 * itself.
 */
const ancestorsOf = (directory: string): readonly string[] => {
  const parts = Str.split(directory, SEPARATOR);
  return pipe(
    Arr.makeBy(parts.length, (depth) => Arr.join(Arr.take(parts, depth), SEPARATOR)),
    Arr.filter((ancestor) => ancestor !== directory),
  );
};

/**
 * Tells whether Cargo reads a Cargo.lock, being beside a crate that is a workspace root or not
 * inside any workspace.
 */
const readsCargoLock =
  (manifests: readonly string[], workspaces: readonly string[]) =>
  ({ name }: Listed): boolean => {
    const directory = directoryOf(name);
    const insideWorkspace = pipe(
      ancestorsOf(directory),
      Arr.some((ancestor) => Arr.contains(workspaces, ancestor)),
    );
    return (
      Arr.contains(manifests, directory) &&
      (Arr.contains(workspaces, directory) || !insideWorkspace)
    );
  };

/** Tells whether a Cargo.toml text declares a Cargo workspace. */
const isWorkspaceManifest = (source: Option.Option<string>): boolean =>
  Option.exists(source, (text) => CARGO_WORKSPACE.test(text));

/** Gives the directories of several listed files. */
const directoriesOf = (entries: readonly Listed[]): readonly string[] =>
  pipe(
    entries,
    Arr.map(({ name }) => directoryOf(name)),
  );

/** Finds the directories whose Cargo.toml is a workspace root. */
const cargoWorkspaces = Effect.fn("cargoWorkspaces")(function* cargoWorkspaces(
  manifests: readonly Listed[],
) {
  const files = yield* RepositoryFiles;
  const roots = yield* pipe(
    manifests,
    Effect.filter(({ file }) => files.readFile(file).pipe(Effect.map(isWorkspaceManifest))),
  );
  return directoriesOf(roots);
});

/**
 * Gives the part of a path before its .pnpm directory, so files of one generated directory are
 * reported once.
 */
const pnpmDirectoryOf = ({ name }: Listed): string =>
  pipe(
    name,
    Str.indexOf(PNPM_DIRECTORY),
    Option.getOrElse(() => START),
    (end) => Str.slice(START, end)(name),
  );

/** Reports each committed .pnpm directory once. */
const pnpmOutputs = (present: readonly Listed[]): readonly Problem[] =>
  pipe(
    present,
    Arr.filter(isPnpmOutput),
    Arr.dedupeWith((left, right) => pnpmDirectoryOf(left) === pnpmDirectoryOf(right)),
    Arr.map(pnpmOutput),
  );

/** Orders listed files from the shallowest path to the deepest. */
const byDepth: Order.Order<Listed> = Order.mapInput(
  Order.Number,
  ({ name }: Listed) => Str.split(name, "/").length,
);

/**
 * Reports Rust leftovers: unmanaged crates when Cargo management is off, and stray lockfiles,
 * configs and setup steps when it is on.
 */
const cargoProblems = (
  present: readonly Listed[],
  enabled: boolean,
): Effect.Effect<readonly Problem[], never, RepositoryFiles> => {
  if (!enabled) {
    return Effect.succeed(
      pipe(
        present,
        Arr.filter(isCargoManifest),
        Arr.match({
          onEmpty: (): readonly Problem[] => [],
          onNonEmpty: (manifests) => [cargoOutsidePnpm(Arr.min(manifests, byDepth))],
        }),
      ),
    );
  }
  return Effect.gen(function* enabledCargoProblems() {
    const manifests = pipe(present, Arr.filter(isCargoManifest));
    const workspaces = yield* cargoWorkspaces(manifests);
    const reads = readsCargoLock(directoriesOf(manifests), workspaces);
    const setup = yield* scanText(pipe(present, Arr.filter(isScannedText)), setupProblems);
    return [
      ...pipe(
        present,
        Arr.filter((entry) => CARGO_LOCK_FILE.test(entry.name) && !reads(entry)),
        Arr.map(nestedCargoLock),
      ),
      ...pipe(present, Arr.filter(isLegacyCargoConfig), Arr.map(legacyCargoConfig)),
      ...pnpmOutputs(present),
      ...setup,
    ];
  });
};

/** Collects unneeded lockfiles and, when the repository has Rust crates, the Cargo leftovers. */
const unneededIn = Effect.fn("unneededIn")(function* unneededIn(root: string, enabled: boolean) {
  const listed = yield* listedFiles(root);
  const present = yield* presentFiles(listed);
  const lockfiles = pipe(present, Arr.filter(unneededLockfile(present)), Arr.map(foreignLockfile));
  if (!pipe(present, Arr.some(isCargoManifest))) {
    return lockfiles;
  }
  const cargo = yield* cargoProblems(present, enabled);
  return [...lockfiles, ...cargo];
});

/**
 * Finds files and setup steps in a pnpm repository that its package manager makes unneeded.
 * @internal
 */
export const checkUnneededFiles = Effect.fn("checkUnneededFiles")(function* checkUnneededFiles(
  root: string,
) {
  const workspace = yield* workspaceManifest(root);
  if (Option.isNone(workspace)) {
    return [];
  }
  return yield* unneededIn(root, cargoEnabled(workspace.value));
});
