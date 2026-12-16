import { baseName } from "@r_masseater/quinvaro/path";
import { String as Str } from "effect";
import { extname } from "pathe";

import { checkBannedTool, patternsBy, spawnPattern } from "./banned-tool.ts";
import type { BannedTool } from "./banned-tool.ts";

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

const isPythonFile = (name: string): boolean => {
  const base = baseName(name);
  return (
    PYTHON_EXTENSIONS.has(extname(base)) ||
    PYTHON_NAMES.has(base) ||
    (Str.startsWith("requirements")(base) && Str.endsWith(".txt")(base))
  );
};

/** @hime5 msch.ban-tools.python.spawn-patterns */
const SPAWN_PATTERNS: readonly RegExp[] = [
  spawnPattern(String.raw`python[\d.]*|pip3?|pipx|uvx?|poetry`),
];

/** @hime5 msch.ban-tools.python.command-patterns */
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

/** @hime5 msch.ban-tools.python.tool-patterns */
const TOOL_PATTERNS: readonly RegExp[] = [
  /^[ \t]*["']?(?:python|uv|pipx|poetry|ruff|pdm|hatch|pipx:[^"'\s=]+)["']?[ \t]*(?:=|[ \t]+\S)/gmu,
];

/** @hime5 msch.ban-tools.python.banned-tool */
const PYTHON: BannedTool = {
  fileRule: "python-file",
  commandRule: "python-command",
  isFile: ({ name }) => isPythonFile(name),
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

/** @internal */
export const checkPython = (root: string): ReturnType<typeof checkBannedTool> =>
  checkBannedTool(root, PYTHON);
