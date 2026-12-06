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

const checkerInputs = ["**/fixtures/**"];

const vendored = ["**/upstream/**", "**/hooks/vendor/**"];

export const exempt = [...generated, ...checkerInputs, ...vendored];
