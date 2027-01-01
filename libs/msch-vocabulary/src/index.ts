/** @hime5 msch.config.japanese-letter */
export const JAPANESE = /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u;

/** @hime5 msch.config.decision-model */
export const DECISION_MODEL = "cloudflare/@cf/cloudflare/clef-flash";

/** @hime5 msch.config.decision-timeout */
export const DECISION_TIMEOUT_MS = 50_000;

/** @hime5 msch.config.usage-spool */
export const USAGE_SPOOL = "node_modules/.cache/usage-meter.sqlite";

/** @hime5 msch.config.usage-task */
export const USAGE_TASK = "usage";

export { RENOVATE_PRESET, SELF_HOMEPAGE, SELF_NAME, SELF_REPOSITORY } from "./self.ts";
export { checkerInputs, exempt, generated, modTypes, vendored } from "./exempt.ts";
export { INSTRUMENTATION, requiredStack } from "./required-stack.ts";
export {
  CLOSURE_FILE,
  FINGERPRINT_FILE,
  INSTALLED_LOCK_FILE,
  INSTALL_STATE_FILE,
} from "./locked-closure-paths.ts";
export { TOOL_NAME } from "./tool-name.ts";
export { WORKSPACE_GROUPS } from "./workspace-groups.ts";
export { RUN_NAME_PREFIX } from "./workflow.ts";
export {
  ACTION_FILES,
  CARGO_DEPENDENCY_TABLES,
  CARGO_LOCK_FILE,
  CARGO_TOML_FILE,
  RUST_TOOLCHAIN_FILE,
  CONCRETE_BOUNDARY_GLOBALS,
  DECLARATION_EXTENSIONS,
  DECLARATION_EXTENSION_BY_BUILT,
  ENTRIES_DIRECTORY,
  FILE_READ_EXACT_MODULES,
  GIT_ATTR_EXCLUDED,
  INSTALL_REGISTRY,
  JSONC_EXTENSION,
  JSX_MODULE_EXTENSIONS,
  MSCH_ORACLES,
  NO_TASKS,
  PLUGIN_DEFINITION_FILE,
  PLUGIN_FILE,
  PUBLIC_REGISTRY,
  REGISTRY_PACKAGE_PATTERN,
  RUN_TASKS,
  SCRIPT_LANGUAGE,
  SHELL_CODE_LANGUAGES,
  SHELL_INTERPRETER,
  SHELL_INTERPRETERS,
  SKILLS_END,
  SKILLS_START,
  STACK_CATALOG,
  TASK_NAMES,
  TEST_TASK_NAMES,
  TREE_SITTER_GRAMMAR,
  TS_WRAPPER_TYPE,
  PLAIN_FUNCTION_RULE,
  TS_WRAPPER_TYPES,
  VERIFY_TASK,
  WILDCARD_CHARACTERS,
  DEVIATION_SECTION,
  WORKSPACE_SECTION,
  WORKSPACE_SECTIONS,
  YAML_EXTENSIONS,
  ZIZMOR_ONLINE,
} from "./shared.ts";
