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

/** @hime5 msch.unneeded-files.workspace-file Name of the pnpm workspace file, where Cargo management is turned on. */
const WORKSPACE_FILE = "pnpm-workspace.yaml";

/** @hime5 msch.unneeded-files.pnpm-directory Directory pnpm writes Rust toolchains and vendored crates into, which must not be committed. */
const PNPM_DIRECTORY = ".pnpm/";

/** @hime5 msch.unneeded-files.separator Character between segments of a repository path. */
const SEPARATOR = "/";

/** @hime5 msch.unneeded-files.cargo-manifest-file Matches Cargo.toml files, whose presence means the repository has Rust crates. */
const CARGO_MANIFEST_FILE = /(?:^|\/)Cargo\.toml$/u;

/** @hime5 msch.unneeded-files.cargo-lock-file Matches Cargo.lock files, of which only those Cargo reads may stay. */
const CARGO_LOCK_FILE = /(?:^|\/)Cargo\.lock$/u;

/** @hime5 msch.unneeded-files.pnpm-output Matches files inside a .pnpm directory that pnpm install generates. */
const PNPM_OUTPUT = /(?:^|\/)\.pnpm\//u;

/** @hime5 msch.unneeded-files.cargo-workspace Finds the [workspace] table that makes a Cargo.toml the root of a Cargo workspace. */
const CARGO_WORKSPACE = /^\[workspace\]/mu;

/** @hime5 msch.unneeded-files.legacy-cargo-config Matches the old extensionless .cargo/config, which Cargo warns about next to the TOML one. */
const LEGACY_CARGO_CONFIG = /(?:^|\/)\.cargo\/config$/u;

/** @hime5 msch.unneeded-files.cargo-config-file Matches .cargo/config.toml, which pnpm install may write. */
const CARGO_CONFIG_FILE = /(?:^|\/)\.cargo\/config\.toml$/u;

/** @hime5 msch.unneeded-files.pnpm-cargo-start Opening marker of the section pnpm writes into .cargo/config.toml. */
const PNPM_CARGO_START = /# >>> pnpm-managed cargo sources >>>/u;

/** @hime5 msch.unneeded-files.pnpm-cargo-block Whole section pnpm writes into .cargo/config.toml, removed to see whether anything hand-written remains. */
const PNPM_CARGO_BLOCK =
  /# >>> pnpm-managed cargo sources >>>[\s\S]*?# <<< pnpm-managed cargo sources <<<\n?/gu;

/** @hime5 msch.unneeded-files.setup-patterns Commands and CI actions that install a Rust toolchain or fetch crates, which pnpm install already does. */
const SETUP_PATTERNS: readonly RegExp[] = [
  /(?<![\w./@-])rustup[ \t]+(?:toolchain[ \t]+install|install|update|default|override[ \t]+set|target[ \t]+add|component[ \t]+add)\b/gu,
  /(?<![\w./@-])cargo[ \t]+(?:vendor|fetch)\b/gu,
  /\buses:\s*["']?(?:dtolnay\/rust-toolchain|actions-rust-lang\/setup-rust-toolchain|actions-rs\/toolchain|moonrepo\/setup-rust)\b/gu,
];

/** @hime5 msch.unneeded-files.install-patterns Commands that install a Rust tool from crates pnpm does not vendor. */
const INSTALL_PATTERNS: readonly RegExp[] = [/(?<![\w./@-])cargo[ \t]+b?install\b/gu];

/** @hime5 msch.unneeded-files.tool-patterns Rust entries in a .tool-versions or mise file, which duplicate the toolchain pnpm installs. */
const TOOL_PATTERNS: readonly RegExp[] = [
  /^[ \t]*["']?(?:rust|rustup)["']?[ \t]*(?:=|[ \t]+\S)/gmu,
];

/** @hime5 msch.unneeded-files.start Offset of a path's beginning, used when it holds no .pnpm directory. */
const START = 0;

/** @hime5 msch.unneeded-files.last-segment Count of path segments dropped to get a file's directory. */
const LAST_SEGMENT = 1;

/** @hime5 msch.unneeded-files.first-line Line findings about a whole file are placed on. */
const FIRST_LINE = 1;

/** @hime5 msch.unneeded-files.first-column Column findings about a whole file are placed on. */
const FIRST_COLUMN = 1;

/** @hime5 msch.unneeded-files.whole-match Index of the full matched text in a regular expression match. */
const WHOLE_MATCH = 0;

/** @hime5 msch.unneeded-files.file-rule Rule name for files that should be deleted or ignored. */
const FILE_RULE: RuleName = "unneeded-file";

/** @hime5 msch.unneeded-files.setup-rule Rule name for Rust setup steps that pnpm install makes redundant. */
const SETUP_RULE: RuleName = "unneeded-setup";

/** @hime5 msch.unneeded-files.cargo-rule Rule name for Rust crates that pnpm is not set up to manage. */
const CARGO_RULE: RuleName = "cargo-outside-pnpm";

const CargoSettings = Schema.Struct({ enabled: Schema.optionalKey(Schema.Boolean) });

const WorkspaceFile = Schema.Struct({ cargo: Schema.optionalKey(CargoSettings) });

const decodeWorkspaceFile = Schema.decodeUnknownOption(WorkspaceFile);

const cargoEnabled = (manifest: unknown): boolean =>
  pipe(
    decodeWorkspaceFile(manifest),
    Option.flatMap(({ cargo }) => Option.fromUndefinedOr(cargo)),
    Option.flatMap(({ enabled }) => Option.fromUndefinedOr(enabled)),
    Option.getOrElse(() => false),
  );

const problemAtStart =
  (rule: RuleName, message: string) =>
  ({ file }: Listed): Problem => ({
    file,
    line: FIRST_LINE,
    column: FIRST_COLUMN,
    rule,
    message,
  });

const foreignLockfile = problemAtStart(
  FILE_RULE,
  "pnpm-lock.yaml is this repository's lockfile, and pnpm never reads this one. Delete it.",
);

const nestedCargoLock = problemAtStart(
  FILE_RULE,
  "Cargo reads only the Cargo.lock beside the workspace's Cargo.toml, and pnpm install writes that one. Delete this one.",
);

const legacyCargoConfig = problemAtStart(
  FILE_RULE,
  "pnpm install writes .cargo/config.toml, and Cargo warns when .cargo/config sits beside it. Move its settings into .cargo/config.toml and delete it.",
);

const pnpmOutput = problemAtStart(
  FILE_RULE,
  "pnpm install writes .pnpm/ from Cargo.lock and rust-toolchain.toml. Add this .pnpm directory to .gitignore and keep it out of the repository.",
);

const pnpmCargoConfig = problemAtStart(
  FILE_RULE,
  "pnpm install writes this .cargo/config.toml, and it holds nothing else. Add /.cargo/config.toml to .gitignore and keep it out of the repository.",
);

const generatedCargoConfig = (entry: Listed, source: string): readonly Problem[] => {
  if (!CARGO_CONFIG_FILE.test(entry.name) || !PNPM_CARGO_START.test(source)) {
    return [];
  }
  if (Str.isNonEmpty(Str.trim(Str.replaceAll(PNPM_CARGO_BLOCK, "")(source)))) {
    return [];
  }
  return [pnpmCargoConfig(entry)];
};

const cargoOutsidePnpm = problemAtStart(
  CARGO_RULE,
  `pnpm does not manage these crates. Set \`cargo: { enabled: true }\` in ${WORKSPACE_FILE} so pnpm install fetches the crates and the Rust toolchain.`,
);

const setupProblem =
  ({ file }: Listed, source: string, advice: (command: string) => string) =>
  (found: RegExpMatchArray): Problem => ({
    file,
    ...positionOf(source)(found.index ?? WHOLE_MATCH),
    rule: SETUP_RULE,
    message: advice(Str.trim(found[WHOLE_MATCH])),
  });

const removeSetup = (command: string): string =>
  `pnpm install already installs the toolchain in rust-toolchain.toml and vendors the crates in Cargo.lock. Remove \`${command}\`.`;

const buildInstead = (command: string): string =>
  `\`${command}\` fetches crates that pnpm does not vendor. Add the tool as a dependency of a Cargo workspace that pnpm vendors, and build its binary there with \`cargo build -p <crate> --bin <name>\`.`;

const setupPatternsFor = (entry: Listed): readonly RegExp[] => {
  if (isToolVersions(entry)) {
    return [...SETUP_PATTERNS, ...TOOL_PATTERNS];
  }
  return SETUP_PATTERNS;
};

const matchesOf =
  (source: string) =>
  (patterns: readonly RegExp[]): readonly RegExpMatchArray[] =>
    pipe(
      patterns,
      Arr.flatMap((pattern) => Arr.fromIterable(Str.matchAll(pattern)(source))),
    );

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

const matches =
  (pattern: RegExp) =>
  ({ name }: Listed): boolean =>
    pattern.test(name);

const isCargoManifest = matches(CARGO_MANIFEST_FILE);

const isLegacyCargoConfig = matches(LEGACY_CARGO_CONFIG);

const isPnpmOutput = matches(PNPM_OUTPUT);

const directoryOf = (name: string): string =>
  pipe(Str.split(name, SEPARATOR), Arr.dropRight(LAST_SEGMENT), Arr.join(SEPARATOR));

const ancestorsOf = (directory: string): readonly string[] => {
  const parts = Str.split(directory, SEPARATOR);
  return pipe(
    Arr.makeBy(parts.length, (depth) => Arr.join(Arr.take(parts, depth), SEPARATOR)),
    Arr.filter((ancestor) => ancestor !== directory),
  );
};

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

const isWorkspaceManifest = (source: Option.Option<string>): boolean =>
  Option.exists(source, (text) => CARGO_WORKSPACE.test(text));

const directoriesOf = (entries: readonly Listed[]): readonly string[] =>
  pipe(
    entries,
    Arr.map(({ name }) => directoryOf(name)),
  );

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

const pnpmDirectoryOf = ({ name }: Listed): string =>
  pipe(
    name,
    Str.indexOf(PNPM_DIRECTORY),
    Option.getOrElse(() => START),
    (end) => Str.slice(START, end)(name),
  );

const pnpmOutputs = (present: readonly Listed[]): readonly Problem[] =>
  pipe(
    present,
    Arr.filter(isPnpmOutput),
    Arr.dedupeWith((left, right) => pnpmDirectoryOf(left) === pnpmDirectoryOf(right)),
    Arr.map(pnpmOutput),
  );

const byDepth: Order.Order<Listed> = Order.mapInput(
  Order.Number,
  ({ name }: Listed) => Str.split(name, "/").length,
);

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

/** @internal */
export const checkUnneededFiles = Effect.fn("checkUnneededFiles")(function* checkUnneededFiles(
  root: string,
) {
  const workspace = yield* workspaceManifest(root);
  if (Option.isNone(workspace)) {
    return [];
  }
  return yield* unneededIn(root, cargoEnabled(workspace.value));
});
