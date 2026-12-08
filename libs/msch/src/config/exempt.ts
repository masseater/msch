/** @hime5 msch.exempt.generated */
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

/** @hime5 msch.exempt.checker-inputs */
const checkerInputs = ["**/fixtures/**"];

/** @hime5 msch.exempt.vendored */
const vendored = ["**/upstream/**", "**/hooks/vendor/**"];

/** @hime5 msch.exempt.exempt */
export const exempt = [...generated, ...checkerInputs, ...vendored];
