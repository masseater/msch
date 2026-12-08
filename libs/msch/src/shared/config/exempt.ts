/**
 * Files that tools write, which no check should ask a person to change.
 * @hime5 msch.exempt.generated
 */
export const generated = [
  "**/routeTree.gen.ts",
  "**/generated/**",
  "**/drizzle/**/snapshot.json",
  ".claude/skills/**",
  ".intent/**",
  "**/CHANGELOG.md",
  ".github/release-please/*manifest.json",
  "**/.release-please-manifest.json",
  "**/*.d.*.ts",
  "**/src-tauri/gen/**",
  "**/.claude-plugin/types/**",
];

/**
 * Fixtures that tests feed to checks, which break the rules on purpose.
 * @hime5 msch.exempt.checker-inputs
 */
const checkerInputs = ["**/fixtures/**"];

/**
 * Code copied from upstream, which follows its own rules.
 * @hime5 msch.exempt.vendored
 */
const vendored = ["**/upstream/**", "**/hooks/vendor/**"];

/**
 * Every file the checks leave alone: generated, fixtures and vendored code.
 * @hime5 msch.exempt.exempt
 */
export const exempt = [...generated, ...checkerInputs, ...vendored];
