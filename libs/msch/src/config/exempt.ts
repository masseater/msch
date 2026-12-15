/** @hime5 msch.exempt.generated */
export const generated = [
  "**/routeTree.gen.ts",
  "**/generated/**",
  "**/drizzle/**/snapshot.json",
  ".intent/**",
  "**/CHANGELOG.md",
  ".github/release-please/*manifest.json",
  "**/.release-please-manifest.json",
  "**/*.d.*.ts",
  "**/src-tauri/gen/**",
  "**/.claude-plugin/types/**",
];

/** @hime5 msch.exempt.checker-inputs */
export const checkerInputs = ["**/fixtures/**"];

/** @hime5 msch.exempt.vendored */
export const vendored = [
  "**/upstream/**",
  "**/hooks/vendor/**",
  ".agents/skills/**",
  ".claude/skills/**",
];

/** @hime5 msch.exempt.exempt */
export const exempt = [...generated, ...checkerInputs, ...vendored];
