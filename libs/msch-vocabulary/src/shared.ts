/** @hime5 msch.derive-cargo-inputs.lock-file */
export const CARGO_LOCK_FILE = "Cargo.lock";

/** @hime5 msch.derive-cargo-inputs.manifest-file */
export const CARGO_TOML_FILE = "Cargo.toml";

/** @hime5 msch.rust.toolchain-file */
export const RUST_TOOLCHAIN_FILE = "rust-toolchain.toml";

/** @hime5 msch.concrete-boundaries.file-read-exact-modules */
export const FILE_READ_EXACT_MODULES: readonly string[] = [
  "node:fs",
  "node:fs/promises",
  "fs",
  "fs/promises",
];

/** @hime5 msch.concrete-boundaries.globals */
export const CONCRETE_BOUNDARY_GLOBALS: readonly string[] = [
  "fetch",
  "WebSocket",
  "Worker",
  "SELF",
  "Miniflare",
];

/** @hime5 msch.package.stack-catalog-name */
export const STACK_CATALOG = "catalog:stack";

/** @hime5 msch.path-existence.wildcard-characters */
export const WILDCARD_CHARACTERS: readonly string[] = ["*", "?", "["];

/** @hime5 msch.registries.public-registry */
export const PUBLIC_REGISTRY = "https://registry.npmjs.org/";

/** @hime5 msch.registries.install-registry */
export const INSTALL_REGISTRY = "https://npm.flatt.tech/";

/** @hime5 msch.recorded-entries.directory */
export const ENTRIES_DIRECTORY = "node_modules/.msch/entries";

/** @hime5 msch.plugins.plugin-file */
export const PLUGIN_FILE = ".claude-plugin/plugin.json";

/** @hime5 msch.plugins.skills-start */
export const SKILLS_START = "<!-- skills:generated -->";

/** @hime5 msch.plugins.skills-end */
export const SKILLS_END = "<!-- /skills:generated -->";

/** @hime5 msch.plugin-definition.file */
export const PLUGIN_DEFINITION_FILE = "plugin.ts";

/** @hime5 msch.workspace-tasks.task-names */
export const TASK_NAMES = { verify: "verify", test: "test", cargoTest: "cargo-test" } as const;

/** @hime5 msch.workspace-tasks.test-task-names */
export const TEST_TASK_NAMES: readonly string[] = [TASK_NAMES.test, TASK_NAMES.cargoTest];

/** @hime5 msch.workspace-tasks.verify-task */
export const VERIFY_TASK: readonly [string, string] = ["tasks", TASK_NAMES.verify];

/** @hime5 msch.workspace-tasks.run-tasks */
export const RUN_TASKS: readonly [string, string] = ["run", "tasks"];

/** @hime5 msch.workspace-tasks.no-tasks */
export const NO_TASKS: {
  readonly verify: readonly string[];
  readonly test: readonly string[];
  readonly native: readonly string[];
} = { verify: [], test: [], native: [] };

/** @hime5 msch.script-comments.language-by-script */
export const SCRIPT_LANGUAGE = {
  javascript: "jsx",
  typescript: "ts",
  tsx: "tsx",
} as const;

/** @hime5 msch.workspace-settings.oracles-path */
export const MSCH_ORACLES: readonly [string, string] = ["msch", "oracles"];

/** @hime5 msch.deviation-entries.section-by-name */
export const DEVIATION_SECTION = {
  overrides: "overrides",
  patchedDependencies: "patchedDependencies",
  packageExtensions: "packageExtensions",
  patch: "patch",
} as const;

export const WORKSPACE_SECTION = {
  overrides: DEVIATION_SECTION.overrides,
  patchedDependencies: DEVIATION_SECTION.patchedDependencies,
  packageExtensions: DEVIATION_SECTION.packageExtensions,
} as const;

export const WORKSPACE_SECTIONS = [
  WORKSPACE_SECTION.overrides,
  WORKSPACE_SECTION.patchedDependencies,
  WORKSPACE_SECTION.packageExtensions,
] as const;

/** @hime5 msch.guard-workflows.zizmor-online-variable */
export const ZIZMOR_ONLINE = "MSCH_ZIZMOR_ONLINE";

/** @hime5 msch.yaml.extensions */
export const YAML_EXTENSIONS = [".yml", ".yaml"] as const;

/** @hime5 msch.yaml.action-files */
export const ACTION_FILES = ["action.yml", "action.yaml"] as const;

/** @hime5 msch.cargo.dependency-tables */
export const CARGO_DEPENDENCY_TABLES = [
  "dependencies",
  "dev-dependencies",
  "build-dependencies",
] as const;

/** @hime5 msch.shell.interpreter-by-name */
export const SHELL_INTERPRETER = {
  sh: "sh",
  bash: "bash",
  zsh: "zsh",
  dash: "dash",
  ksh: "ksh",
} as const;

export const SHELL_INTERPRETERS = [
  SHELL_INTERPRETER.sh,
  SHELL_INTERPRETER.bash,
  SHELL_INTERPRETER.zsh,
  SHELL_INTERPRETER.dash,
  SHELL_INTERPRETER.ksh,
] as const;

/** @hime5 msch.markdown.shell-labels */
const SHELL_MARKDOWN_LABELS = ["shell", "console"] as const;

/** @hime5 msch.markdown.shell-languages */
export const SHELL_CODE_LANGUAGES: readonly string[] = [
  ...SHELL_INTERPRETERS,
  ...SHELL_MARKDOWN_LABELS,
];

/** @hime5 msch.scripts.jsx-module-extensions */
export const JSX_MODULE_EXTENSIONS = [".mjsx", ".cjsx", ".mtsx", ".ctsx"] as const;

/**
 * @hime5 msch.typescript.declaration-extension-by-built
 * @hime5-distinct built-entry declaration mapping owned by zero-dependency msch-vocabulary, independent of hime5
 */
export const DECLARATION_EXTENSION_BY_BUILT = {
  ".cjs": ".d.cts",
  ".js": ".d.ts",
  ".mjs": ".d.mts",
} as const;

export const DECLARATION_EXTENSIONS = [
  DECLARATION_EXTENSION_BY_BUILT[".cjs"],
  DECLARATION_EXTENSION_BY_BUILT[".js"],
  DECLARATION_EXTENSION_BY_BUILT[".mjs"],
] as const;

/** @hime5 msch.json.jsonc-extension */
export const JSONC_EXTENSION = ".jsonc";

/** @hime5 msch.git.excluded-attributes */
export const GIT_ATTR_EXCLUDED = [
  ":(exclude,attr:linguist-vendored)",
  ":(exclude,attr:linguist-generated)",
] as const;

/** @hime5 msch.upstream.registry-package-pattern */
export const REGISTRY_PACKAGE_PATTERN = String.raw`(?:@[^\s/@]+\/)?[^\s/@]+`;

/**
 * @hime5 msch.tree-sitter.grammar-by-name
 * @hime5-distinct Tree-sitter grammar names are independent of workflow step shell languages
 */
export const TREE_SITTER_GRAMMAR = {
  bash: "bash",
  "c-sharp": "c-sharp",
  cpp: "cpp",
  css: "css",
  go: "go",
  java: "java",
  javascript: "javascript",
  php: "php",
  powershell: "powershell",
  python: "python",
  ruby: "ruby",
  rust: "rust",
  tsx: "tsx",
  typescript: "typescript",
} as const;

/** @hime5 msch.ast.wrapper-expression-type-by-name */
export const TS_WRAPPER_TYPE = {
  asExpression: "TSAsExpression",
  satisfiesExpression: "TSSatisfiesExpression",
  nonNullExpression: "TSNonNullExpression",
  typeAssertion: "TSTypeAssertion",
  instantiationExpression: "TSInstantiationExpression",
  chainExpression: "ChainExpression",
  parenthesizedExpression: "ParenthesizedExpression",
} as const;

export const TS_WRAPPER_TYPES = [
  TS_WRAPPER_TYPE.asExpression,
  TS_WRAPPER_TYPE.satisfiesExpression,
  TS_WRAPPER_TYPE.nonNullExpression,
  TS_WRAPPER_TYPE.typeAssertion,
  TS_WRAPPER_TYPE.instantiationExpression,
  TS_WRAPPER_TYPE.chainExpression,
  TS_WRAPPER_TYPE.parenthesizedExpression,
] as const;

/** @hime5 msch.shared.plain-function-rule */
export const PLAIN_FUNCTION_RULE = "msch-lint/plain-function-is-pure";
