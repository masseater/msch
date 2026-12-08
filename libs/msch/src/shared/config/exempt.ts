/** @hime5 msch.exempt.generated Files that tools write, which no check should ask a person to change. */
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

/** @hime5 msch.exempt.checker-inputs Fixtures that tests feed to checks, which break the rules on purpose. */
const checkerInputs = ["**/fixtures/**"];

/** @hime5 msch.exempt.vendored Code copied from upstream, which follows its own rules. */
const vendored = ["**/upstream/**", "**/hooks/vendor/**"];

/** @hime5 msch.exempt.exempt Every file the checks leave alone: generated, fixtures and vendored code. */
export const exempt = [...generated, ...checkerInputs, ...vendored];
