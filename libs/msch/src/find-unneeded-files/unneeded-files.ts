import { baseName, parent, segments } from "@r_masseater/quinvaro/path";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Order, Schema, String as Str, pipe } from "effect";

import {
  isScannedText,
  isToolVersions,
  listedFiles,
  presentFiles,
  scanText,
} from "#/scanned-files.ts";
import type { Listed } from "#/scanned-files.ts";
import { positionOf } from "#/text-position.ts";
import { workspaceManifest } from "#/workspace/index.ts";

import { unneededLockfile } from "./lockfiles.ts";
import { hasWorkspaceSection } from "./toml-workspace.ts";

/** @hime5 msch.unneeded-files.workspace-file */
const WORKSPACE_FILE = "pnpm-workspace.yaml";

/** @hime5 msch.unneeded-files.pnpm-directory */
const PNPM_DIRECTORY = ".pnpm/";

/** @hime5 msch.unneeded-files.separator */
const SEPARATOR = "/";

/** @hime5 msch.unneeded-files.pnpm-cargo-start */
const PNPM_CARGO_START = "# >>> pnpm-managed cargo sources >>>";

/** @hime5 msch.unneeded-files.pnpm-cargo-end */
const PNPM_CARGO_END = "# <<< pnpm-managed cargo sources <<<";

/** @hime5 msch.unneeded-files.setup-patterns */
const SETUP_PATTERNS: readonly RegExp[] = [
  /(?<![\w./@-])rustup[ \t]+(?:toolchain[ \t]+install|install|update|default|override[ \t]+set|target[ \t]+add|component[ \t]+add)\b/gu,
  /(?<![\w./@-])cargo[ \t]+(?:vendor|fetch)\b/gu,
  /\buses:\s*["']?(?:dtolnay\/rust-toolchain|actions-rust-lang\/setup-rust-toolchain|actions-rs\/toolchain|moonrepo\/setup-rust)\b/gu,
];

/** @hime5 msch.unneeded-files.install-patterns */
const INSTALL_PATTERNS: readonly RegExp[] = [/(?<![\w./@-])cargo[ \t]+b?install\b/gu];

/** @hime5 msch.unneeded-files.tool-patterns */
const TOOL_PATTERNS: readonly RegExp[] = [
  /^[ \t]*["']?(?:rust|rustup)["']?[ \t]*(?:=|[ \t]+\S)/gmu,
];

/** @hime5 msch.unneeded-files.start */
const START = 0;

/** @hime5 msch.unneeded-files.last-segment */
const LAST_SEGMENT = 1;

/** @hime5 msch.unneeded-files.first-line */
const FIRST_LINE = 1;

/** @hime5 msch.unneeded-files.first-column */
const FIRST_COLUMN = 1;

/** @hime5 msch.unneeded-files.whole-match */
const WHOLE_MATCH = 0;

/** @hime5 msch.unneeded-files.file-rule */
const FILE_RULE: RuleName = "unneeded-file";

/** @hime5 msch.unneeded-files.setup-rule */
const SETUP_RULE: RuleName = "unneeded-setup";

/** @hime5 msch.unneeded-files.cargo-rule */
const CARGO_RULE: RuleName = "cargo-outside-pnpm";

/** @hime5 msch.unneeded-files.cargo-settings */
const CargoSettings = Schema.Struct({ enabled: Schema.optionalKey(Schema.Boolean) });

/** @hime5 msch.unneeded-files.workspace-file-schema */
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

const isCargoConfigFile = (name: string): boolean =>
  baseName(parent(name)) === ".cargo" && baseName(name) === "config.toml";

/** @hime5 msch.unneeded-files.newline-length */
const NEWLINE_LENGTH = 1;

const skipTrailingNewline = (rest: string, offset: number): number => {
  if (Option.contains(Str.charAt(offset)(rest), "\n")) {
    return offset + NEWLINE_LENGTH;
  }
  return offset;
};

const nextBlockBounds = (
  rest: string,
): Option.Option<{ readonly start: number; readonly afterEnd: number }> => {
  const start = Str.indexOf(PNPM_CARGO_START)(rest);
  if (Option.isNone(start)) {
    return Option.none();
  }
  const afterStart = start.value + PNPM_CARGO_START.length;
  const endOffset = Str.indexOf(PNPM_CARGO_END)(Str.slice(afterStart)(rest));
  if (Option.isNone(endOffset)) {
    return Option.none();
  }
  const afterEnd = skipTrailingNewline(rest, afterStart + endOffset.value + PNPM_CARGO_END.length);
  return Option.some({ start: start.value, afterEnd });
};

const withoutPnpmCargoBlocks = (source: string): string => {
  let result = "";
  let remaining = source;
  while (Str.isNonEmpty(remaining)) {
    const bounds = nextBlockBounds(remaining);
    if (Option.isNone(bounds)) {
      return `${result}${remaining}`;
    }
    result += Str.slice(START, bounds.value.start)(remaining);
    remaining = Str.slice(bounds.value.afterEnd)(remaining);
  }
  return result;
};

const generatedCargoConfig = (entry: Listed, source: string): readonly Problem[] => {
  if (!isCargoConfigFile(entry.name) || !Str.includes(PNPM_CARGO_START)(source)) {
    return [];
  }
  if (Str.isNonEmpty(Str.trim(withoutPnpmCargoBlocks(source)))) {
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

const isCargoManifest = ({ name }: Listed): boolean => baseName(name) === "Cargo.toml";

const isCargoLock = ({ name }: Listed): boolean => baseName(name) === "Cargo.lock";

const isLegacyCargoConfig = ({ name }: Listed): boolean =>
  baseName(parent(name)) === ".cargo" && baseName(name) === "config";

const isPnpmOutput = ({ name }: Listed): boolean =>
  Arr.contains(Arr.dropRight(segments(name), LAST_SEGMENT), ".pnpm");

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
  Option.exists(source, hasWorkspaceSection);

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
        Arr.filter((entry) => isCargoLock(entry) && !reads(entry)),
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
