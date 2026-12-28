import { firstPositionalArg } from "@r_masseater/msch-workspace/command-operands";
import { baseName } from "@r_masseater/quinvaro";
import { Array as Arr, Option, String as Str } from "effect";
import { extname } from "pathe";

import { checkBannedTool, shownLaunch } from "./banned-tool.ts";
import type { BannedTool, Launch } from "./banned-tool.ts";

/** @hime5 msch.ban-tools.python.value-flags */
const PYTHON_VALUE_FLAGS = new Set([
  "--directory",
  "--project",
  "--config-file",
  "--cache-dir",
  "--python",
  "--color",
  "-C",
  "--index-url",
  "-i",
  "--extra-index-url",
  "--target",
  "-t",
]);

/** @hime5 msch.ban-tools.python.file-extensions */
const PYTHON_EXTENSIONS = new Set([".py", ".pyi", ".pyw", ".pyx", ".ipynb"]);

/** @hime5 msch.ban-tools.python.file-names */
const PYTHON_NAMES = new Set([
  "pyproject.toml",
  "uv.lock",
  "uv.toml",
  "poetry.lock",
  "Pipfile",
  "Pipfile.lock",
  "setup.cfg",
  "tox.ini",
  "pytest.ini",
  ".python-version",
]);

/** @hime5 msch.ban-tools.python.programs */
const PYTHON_PROGRAMS = new Set(["pip", "pip3", "pipx", "uv", "uvx", "poetry"]);

/** @hime5 msch.ban-tools.python.pip-subcommands */
const PIP_SUBCOMMANDS = new Set([
  "install",
  "uninstall",
  "download",
  "freeze",
  "wheel",
  "compile",
  "sync",
]);

/** @hime5 msch.ban-tools.python.pipx-subcommands */
const PIPX_SUBCOMMANDS = new Set(["run", "install", "inject", "upgrade"]);

/** @hime5 msch.ban-tools.python.uv-subcommands */
const UV_SUBCOMMANDS = new Set([
  "run",
  "sync",
  "lock",
  "pip",
  "tool",
  "venv",
  "add",
  "remove",
  "python",
  "export",
  "build",
  "publish",
  "init",
  "tree",
  "cache",
  "self",
]);

/** @hime5 msch.ban-tools.python.poetry-subcommands */
const POETRY_SUBCOMMANDS = new Set([
  "run",
  "install",
  "add",
  "lock",
  "build",
  "publish",
  "shell",
  "export",
]);

/** @hime5 msch.ban-tools.python.actions */
const PYTHON_ACTIONS = new Set([
  "actions/setup-python",
  "astral-sh/setup-uv",
  "astral-sh/ruff-action",
  "snok/install-poetry",
  "abatilo/actions-poetry",
  "conda-incubator/setup-miniconda",
  "mamba-org/setup-micromamba",
  "pdm-project/setup-pdm",
]);

/** @hime5 msch.ban-tools.python.tools */
const PYTHON_TOOLS = new Set(["python", "uv", "pipx", "poetry", "ruff", "pdm", "hatch"]);

/** @hime5 msch.ban-tools.python.prefix */
const PYTHON_PREFIX = "python";

/** @hime5 msch.ban-tools.python.pipx-prefix */
const PIPX_PREFIX = "pipx:";

const isVersionChar = (ch: string): boolean => (ch >= "0" && ch <= "9") || ch === ".";

const isPythonInterpreter = (name: string): boolean => {
  if (!Str.startsWith(PYTHON_PREFIX)(name)) {
    return false;
  }
  const suffix = Str.slice(PYTHON_PREFIX.length)(name);
  return Str.isEmpty(suffix) || Arr.every(Arr.fromIterable(suffix), isVersionChar);
};

const isBannedProgram = (program: string): boolean => {
  const base = baseName(program);
  return isPythonInterpreter(base) || PYTHON_PROGRAMS.has(base);
};

const isBannedAction = (uses: string): boolean => {
  const slug = Arr.headNonEmpty(Str.split("@")(uses));
  return PYTHON_ACTIONS.has(slug) || Str.startsWith("pypa/")(slug);
};

const isBannedToolName = (tool: string): boolean =>
  PYTHON_TOOLS.has(tool) || Str.startsWith(PIPX_PREFIX)(tool);

const hasSubcommand = (allowed: ReadonlySet<string>, args: readonly string[]): boolean =>
  Option.exists(firstPositionalArg(args, PYTHON_VALUE_FLAGS), (arg) => allowed.has(arg));

/** @hime5 msch.ban-tools.python.subcommands-by-program */
const SUBCOMMANDS_BY_PROGRAM = new Map<string, ReadonlySet<string>>([
  ["pip", PIP_SUBCOMMANDS],
  ["pip3", PIP_SUBCOMMANDS],
  ["pipx", PIPX_SUBCOMMANDS],
  ["uv", UV_SUBCOMMANDS],
  ["poetry", POETRY_SUBCOMMANDS],
]);

const isBannedLaunch = (program: string, args: readonly string[]): boolean => {
  if ((isPythonInterpreter(program) || program === "uvx") && Arr.isReadonlyArrayNonEmpty(args)) {
    return true;
  }
  const allowed = Option.fromUndefinedOr(SUBCOMMANDS_BY_PROGRAM.get(program));
  return Option.exists(allowed, (subcommands) => hasSubcommand(subcommands, args));
};

const bannedLaunch = (launch: Launch): Option.Option<string> => {
  if (isBannedLaunch(baseName(launch.program), launch.args)) {
    return Option.some(shownLaunch(launch));
  }
  return Option.none();
};

const isPythonFile = (name: string): boolean => {
  const base = baseName(name);
  return (
    PYTHON_EXTENSIONS.has(extname(base)) ||
    PYTHON_NAMES.has(base) ||
    (Str.startsWith("requirements")(base) && Str.endsWith(".txt")(base))
  );
};

/** @hime5 msch.ban-tools.python.banned-tool */
const PYTHON: BannedTool = {
  fileRule: "python-file",
  commandRule: "python-command",
  isFile: ({ name }) => isPythonFile(name),
  isBannedProgram,
  bannedLaunch,
  isBannedAction,
  isBannedToolName,
  fileMessage: () =>
    "Python is not used in this repository. Replace this file with TypeScript or Rust.",
  commandMessage: (command) =>
    `Python is not used in this repository. Remove \`${command}\` and do the work in TypeScript or Rust.`,
};

/** @internal */
export const checkPython = (root: string): ReturnType<typeof checkBannedTool> =>
  checkBannedTool(root, PYTHON);
