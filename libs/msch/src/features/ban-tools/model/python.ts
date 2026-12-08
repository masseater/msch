import { checkBannedTool, patternsBy, spawnPattern } from "./banned-tool.ts";
import type { BannedTool } from "./banned-tool.ts";

/**
 * Matches Python sources, notebooks and the manifests and lockfiles of Python tooling.
 * @hime5 msch.ban-tools.python.file-pattern
 */
const PYTHON_FILE =
  /(?:\.(?:py|pyi|pyw|pyx|ipynb)|(?:^|\/)(?:pyproject\.toml|uv\.lock|uv\.toml|poetry\.lock|Pipfile|Pipfile\.lock|setup\.cfg|tox\.ini|pytest\.ini|\.python-version|requirements[^/]*\.txt))$/u;

/**
 * Matches code that spawns python, pip, pipx, uv or poetry as a process.
 * @hime5 msch.ban-tools.python.spawn-patterns
 */
const SPAWN_PATTERNS: readonly RegExp[] = [
  spawnPattern(String.raw`python[\d.]*|pip3?|pipx|uvx?|poetry`),
];

/**
 * Matches Python interpreter and package manager commands, and workflow steps that set up Python
 * tooling.
 * @hime5 msch.ban-tools.python.command-patterns
 */
const COMMAND_PATTERNS: readonly RegExp[] = [
  /(?<![\w./@-])python[\d.]*[ \t]+(?:[-"'$./]|\S+\.py\b)/gu,
  /(?<![\w./@-])pip3?[ \t]+(?:install|uninstall|download|freeze|wheel|compile|sync)\b/gu,
  /(?<![\w./@-])pipx[ \t]+(?:run|install|inject|upgrade)\b/gu,
  /(?<![\w./@-])uvx[ \t]+[^\s=:,;)|&]/gu,
  /(?<![\w./@-])uv[ \t]+(?:run|sync|lock|pip|tool|venv|add|remove|python|export|build|publish|init|tree|cache|self)\b/gu,
  /(?<![\w./@-])poetry[ \t]+(?:run|install|add|lock|build|publish|shell|export)\b/gu,
  ...SPAWN_PATTERNS,
  /\buses:\s*["']?(?:actions\/setup-python|astral-sh\/setup-uv|astral-sh\/ruff-action|pypa\/[\w.-]+|snok\/install-poetry|abatilo\/actions-poetry|conda-incubator\/setup-miniconda|mamba-org\/setup-micromamba|pdm-project\/setup-pdm)\b/gu,
];

/**
 * Matches Python tools pinned in a tool versions file.
 * @hime5 msch.ban-tools.python.tool-patterns
 */
const TOOL_PATTERNS: readonly RegExp[] = [
  /^[ \t]*["']?(?:python|uv|pipx|poetry|ruff|pdm|hatch|pipx:[^"'\s=]+)["']?[ \t]*(?:=|[ \t]+\S)/gmu,
];

/**
 * Ban on Python in favor of TypeScript or Rust, with the files and commands it reports.
 * @hime5 msch.ban-tools.python.banned-tool
 */
const PYTHON: BannedTool = {
  fileRule: "python-file",
  commandRule: "python-command",
  isFile: ({ name }) => PYTHON_FILE.test(name),
  patternsFor: patternsBy({
    spawn: SPAWN_PATTERNS,
    command: COMMAND_PATTERNS,
    toolVersions: TOOL_PATTERNS,
  }),
  fileMessage: () =>
    "Python is not used in this repository. Replace this file with TypeScript or Rust.",
  commandMessage: (command) =>
    `Python is not used in this repository. Remove \`${command}\` and do the work in TypeScript or Rust.`,
};

/**
 * Reports Python files and commands in the repository, whose work belongs in TypeScript or Rust.
 * @internal
 */
export const checkPython = (root: string): ReturnType<typeof checkBannedTool> =>
  checkBannedTool(root, PYTHON);
