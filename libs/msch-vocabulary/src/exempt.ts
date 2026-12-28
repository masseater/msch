/** @hime5 msch.exempt.generated */
export const generated = [
  "**/routeTree.gen.ts",
  "**/generated/**",
  "**/drizzle/**/snapshot.json",
  ".intent/**",
  "**/CHANGELOG.md",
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

/** @hime5 msch-vocabulary.exempt.directories */
export const exempt = [...generated, ...checkerInputs, ...vendored];
