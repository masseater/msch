/** @hime5 msch.derive-cargo-inputs.lock-file */
export const CARGO_LOCK_FILE = "Cargo.lock";

/** @hime5 msch.derive-cargo-inputs.manifest-file */
export const CARGO_TOML_FILE = "Cargo.toml";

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

/** @hime5 msch.cargo.dependency-tables */
export const CARGO_DEPENDENCY_TABLES = [
  "dependencies",
  "dev-dependencies",
  "build-dependencies",
] as const;

/** @hime5 msch.markdown.shell-languages */
export const SHELL_CODE_LANGUAGES = ["sh", "bash", "shell", "console", "zsh"] as const;

const interpretersOf = (languages: readonly string[]): readonly string[] => {
  const kept: string[] = [];
  for (const name of languages) {
    if (name !== "shell" && name !== "console") {
      kept.push(name);
    }
  }
  return kept;
};

/** @hime5 msch.shell.interpreters */
export const SHELL_INTERPRETERS: readonly string[] = interpretersOf(SHELL_CODE_LANGUAGES);

/** @hime5 msch.scripts.jsx-module-extensions */
export const JSX_MODULE_EXTENSIONS = [".mjsx", ".cjsx", ".mtsx", ".ctsx"] as const;

/** @hime5 msch.json.jsonc-extension */
export const JSONC_EXTENSION = ".jsonc";

/** @hime5 msch.git.excluded-attributes */
export const GIT_ATTR_EXCLUDED = [
  ":(exclude,attr:linguist-vendored)",
  ":(exclude,attr:linguist-generated)",
] as const;

/** @hime5 msch.upstream.registry-package-pattern */
export const REGISTRY_PACKAGE_PATTERN = String.raw`(?:@[^\s/@]+\/)?[^\s/@]+`;
