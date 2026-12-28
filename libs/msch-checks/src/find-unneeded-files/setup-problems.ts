import { YAML_EXTENSIONS } from "@r_masseater/msch-vocabulary";
import type { scanText } from "@r_masseater/msch-workspace/scanned-files";
import { isToolVersions } from "@r_masseater/msch-workspace/scanned-files";
import { launchesIn } from "@r_masseater/msch-workspace/shell-launches";
import { positionOf } from "@r_masseater/msch-workspace/text-position";
import { readTomlProgram, tomlEntries, tomlTables } from "@r_masseater/msch-workspace/toml-entries";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Option, Predicate, String as Str, pipe } from "effect";
import { extname } from "pathe";
import { isMap, isPair, isScalar, isSeq, parseAllDocuments } from "yaml";

type Listed = Parameters<typeof scanText>[0][number];
type TomlEntry = ReturnType<typeof tomlEntries>[number];

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];
type Launch = ReturnType<typeof launchesIn>[number];

/** @hime5 msch.setup-problems.rustup-subcommands */
const RUSTUP_SUBCOMMANDS = new Set(["install", "update", "default"]);

/** @hime5 msch.setup-problems.rustup-pairs */
const RUSTUP_PAIRS: readonly (readonly [string, string])[] = [
  ["toolchain", "install"],
  ["override", "set"],
  ["target", "add"],
  ["component", "add"],
];

/** @hime5 msch.setup-problems.cargo-setup-subcommands */
const CARGO_SETUP_SUBCOMMANDS = new Set(["vendor", "fetch"]);

/** @hime5 msch.setup-problems.cargo-install-subcommands */
const CARGO_INSTALL_SUBCOMMANDS = new Set(["install", "binstall"]);

/** @hime5 msch.setup-problems.rust-setup-actions */
const RUST_SETUP_ACTIONS = new Set([
  "dtolnay/rust-toolchain",
  "actions-rust-lang/setup-rust-toolchain",
  "actions-rs/toolchain",
  "moonrepo/setup-rust",
]);

/** @hime5 msch.setup-problems.rust-tools */
const RUST_TOOLS = new Set(["rust", "rustup"]);

/** @hime5 msch.setup-problems.toml-extension */
const TOML_EXTENSION = ".toml";

/** @hime5 msch.setup-problems.tools-table */
const TOOLS_TABLE = "tools";

/** @hime5 msch.setup-problems.tool-path-length */
const TOOL_PATH_LENGTH = 2;

/** @hime5 msch.setup-problems.start */
const START = 0;

/** @hime5 msch.setup-problems.next-index */
const NEXT_INDEX = 1;

/** @hime5 msch.setup-problems.setup-rule */
const SETUP_RULE: RuleName = "unneeded-setup";

/** @hime5 msch.setup-problems.newline-length */
const NEWLINE_LENGTH = 1;

/** @hime5 msch.setup-problems.finding-context */
interface FindingContext {
  readonly entry: Listed;
  readonly source: string;
}

/** @hime5 msch.setup-problems.script-input */
interface ScriptInput {
  readonly context: FindingContext;
  readonly text: string;
  readonly rawText: string;
  readonly baseOffset: number;
}

const removeSetup = (command: string): string =>
  `pnpm install already installs the toolchain in rust-toolchain.toml and vendors the crates in Cargo.lock. Remove \`${command}\`.`;

const buildInstead = (command: string): string =>
  `\`${command}\` fetches crates that pnpm does not vendor. Add the tool as a dependency of a Cargo workspace that pnpm vendors, and build its binary there with \`cargo build -p <crate> --bin <name>\`.`;

const setupFinding = (
  { entry, source }: FindingContext,
  offset: number,
  message: string,
): Problem => ({
  file: entry.file,
  ...positionOf(source)(offset),
  rule: SETUP_RULE,
  message,
});

const isRustupSetup = (first: string, second: string): boolean =>
  RUSTUP_SUBCOMMANDS.has(first) ||
  pipe(
    RUSTUP_PAIRS,
    Arr.some(([left, right]) => first === left && second === right),
  );

const cargoAdvice = (first: string): Option.Option<(command: string) => string> => {
  if (CARGO_SETUP_SUBCOMMANDS.has(first)) {
    return Option.some(removeSetup);
  }
  if (CARGO_INSTALL_SUBCOMMANDS.has(first)) {
    return Option.some(buildInstead);
  }
  return Option.none();
};

const launchAdvice = ({ program, args }: Launch): Option.Option<(command: string) => string> => {
  const first = pipe(
    Arr.head(args),
    Option.getOrElse(() => ""),
  );
  const second = pipe(
    Arr.get(args, NEXT_INDEX),
    Option.getOrElse(() => ""),
  );
  if (program === "rustup" && isRustupSetup(first, second)) {
    return Option.some(removeSetup);
  }
  if (program === "cargo") {
    return cargoAdvice(first);
  }
  return Option.none();
};

const launchLabel = ({ words }: Launch): string => Arr.join(words, " ");

const findFrom = (text: string, needle: string, from: number): Option.Option<number> => {
  if (Str.isEmpty(needle)) {
    return Option.none();
  }
  return pipe(
    Str.slice(from)(text),
    Str.indexOf(needle),
    Option.map((relative) => from + relative),
  );
};

const launchOffset = (text: string, launch: Launch, cursor: number): number => {
  const label = launchLabel(launch);
  const direct = findFrom(text, label, cursor);
  if (Option.isSome(direct)) {
    return direct.value;
  }
  const byProgram = findFrom(text, launch.program, cursor);
  if (Option.isSome(byProgram)) {
    return byProgram.value;
  }
  const fromStart = findFrom(text, launch.program, START);
  return pipe(
    fromStart,
    Option.getOrElse(() => START),
  );
};

const matchedLaunchProblem = (
  input: ScriptInput,
  launch: Launch,
  cursor: number,
): readonly [number, readonly Problem[]] => {
  const advice = launchAdvice(launch);
  if (Option.isNone(advice)) {
    return [cursor, []];
  }
  const localOffset = launchOffset(input.rawText, launch, cursor);
  const label = launchLabel(launch);
  const problem = setupFinding(input.context, input.baseOffset + localOffset, advice.value(label));
  return [localOffset + NEXT_INDEX, [problem]];
};

const shellProblems = (input: ScriptInput): readonly Problem[] => {
  const launches = launchesIn(input.text);
  const [, found] = Arr.mapAccum(launches, START, (cursor, launch) =>
    matchedLaunchProblem(input, launch, cursor),
  );
  return Arr.flatten(found);
};

const isYamlFile = ({ name }: Listed): boolean => Arr.contains(YAML_EXTENSIONS, extname(name));

const actionRepoOf = (uses: string): string => Arr.headNonEmpty(Str.split("@")(uses));

const scalarRange = (node: unknown): readonly [number, number] => {
  if (!Predicate.isReadonlyObject(node) || !Arr.isArray(node["range"])) {
    return [START, START];
  }
  const first = Arr.head(node["range"]);
  const second = Arr.get(node["range"], NEXT_INDEX);
  if (
    Option.isSome(first) &&
    Predicate.isNumber(first.value) &&
    Option.isSome(second) &&
    Predicate.isNumber(second.value)
  ) {
    return [first.value, second.value];
  }
  return [START, START];
};

const scalarStart = (node: unknown): number => {
  const [start] = scalarRange(node);
  return start;
};

const scalarStringOf = (node: unknown): Option.Option<string> => {
  if (isScalar(node) && Predicate.isString(node.value)) {
    return Option.some(node.value);
  }
  return Option.none();
};

const usesProblem = (context: FindingContext, key: unknown, value: string): readonly Problem[] => {
  if (RUST_SETUP_ACTIONS.has(actionRepoOf(value))) {
    return [setupFinding(context, scalarStart(key), removeSetup(`uses: ${value}`))];
  }
  return [];
};

const runProblem = (context: FindingContext, value: unknown, text: string): readonly Problem[] => {
  const [baseOffset, valueEnd] = scalarRange(value);
  const rawText = Str.slice(baseOffset, valueEnd)(context.source);
  return shellProblems({ context, text, rawText, baseOffset });
};

const scalarPairProblems = (
  context: FindingContext,
  key: unknown,
  value: unknown,
): Option.Option<readonly Problem[]> => {
  const keyText = scalarStringOf(key);
  const valueText = scalarStringOf(value);
  if (Option.isNone(keyText) || Option.isNone(valueText)) {
    return Option.none();
  }
  if (keyText.value === "uses") {
    return Option.some(usesProblem(context, key, valueText.value));
  }
  if (keyText.value === "run") {
    return Option.some(runProblem(context, value, valueText.value));
  }
  return Option.none();
};

const yamlProblemsIn =
  (context: FindingContext) =>
  (node: unknown): readonly Problem[] => {
    if (isSeq(node) || isMap(node)) {
      return pipe(node.items, Arr.flatMap(yamlProblemsIn(context)));
    }
    if (!isPair(node)) {
      return [];
    }
    return pipe(
      scalarPairProblems(context, node.key, node.value),
      Option.getOrElse(() => yamlProblemsIn(context)(node.value)),
    );
  };

const yamlProblems = (context: FindingContext): readonly Problem[] =>
  pipe(
    [...parseAllDocuments(context.source, { merge: true })],
    Arr.flatMap((document) => yamlProblemsIn(context)(document.contents)),
  );

const isRustToolEntry = ({ path }: TomlEntry): boolean => {
  const table = Arr.get(path, START);
  const tool = Arr.get(path, NEXT_INDEX);
  return (
    path.length === TOOL_PATH_LENGTH &&
    Option.contains(table, TOOLS_TABLE) &&
    Option.exists(tool, (name) => RUST_TOOLS.has(name))
  );
};

const isRustToolTable = (resolvedKey: readonly (string | number)[]): boolean => {
  const table = Arr.get(resolvedKey, START);
  const tool = Arr.get(resolvedKey, NEXT_INDEX);
  return (
    resolvedKey.length === TOOL_PATH_LENGTH &&
    Option.contains(table, TOOLS_TABLE) &&
    Option.exists(tool, (name) => RUST_TOOLS.has(String(name)))
  );
};

const tomlRangeProblem =
  (context: FindingContext) =>
  (range: readonly [number, number]): Problem => {
    const [start, end] = range;
    const raw = Str.slice(start, end)(context.source);
    return setupFinding(context, start, removeSetup(Str.trim(raw)));
  };

const tomlToolProblems = (context: FindingContext): readonly Problem[] =>
  pipe(
    readTomlProgram(context.source),
    Option.map((program) => [
      ...pipe(
        tomlTables(program),
        Arr.filter((table) => isRustToolTable(table.resolvedKey)),
        Arr.map((table) => tomlRangeProblem(context)(table.key.range)),
      ),
      ...pipe(
        tomlEntries(program),
        Arr.filter(isRustToolEntry),
        Arr.map(({ pair }) => tomlRangeProblem(context)(pair.range)),
      ),
    ]),
    Option.getOrElse((): readonly Problem[] => []),
  );

const lineEntries = (
  text: string,
): readonly { readonly line: string; readonly offset: number }[] => {
  const lines = Str.split("\n")(text);
  const [, found] = Arr.mapAccum(lines, START, (offset, line) => [
    offset + line.length + NEWLINE_LENGTH,
    { line, offset },
  ]);
  return found;
};

const toolVersionsProblems = (context: FindingContext): readonly Problem[] => {
  if (Str.endsWith(TOML_EXTENSION)(context.entry.name)) {
    return tomlToolProblems(context);
  }
  return pipe(
    lineEntries(context.source),
    Arr.flatMap(({ line, offset }) => {
      const trimmed = Str.trim(line);
      if (Str.isEmpty(trimmed) || Str.startsWith("#")(trimmed)) {
        return [];
      }
      const tool = pipe(
        launchesIn(trimmed),
        Arr.head,
        Option.map(({ program }) => program),
      );
      if (Option.exists(tool, (name) => RUST_TOOLS.has(name))) {
        return [setupFinding(context, offset, removeSetup(trimmed))];
      }
      return [];
    }),
  );
};

/** @internal */
export const setupProblemsIn = (entry: Listed, source: string): readonly Problem[] => {
  const context = { entry, source };
  if (isToolVersions(entry)) {
    return toolVersionsProblems(context);
  }
  if (isYamlFile(entry)) {
    return yamlProblems(context);
  }
  return shellProblems({ context, text: source, rawText: source, baseOffset: START });
};

export { hasWorkspaceSection } from "./toml-workspace.ts";
