export const generated = [
  "**/routeTree.gen.ts",
  "**/generated/**",
  "**/drizzle/**/snapshot.json",
  ".claude/skills/**",
  ".intent/**",
  "AGENTS.md",
  "CLAUDE.md",
  "**/CHANGELOG.md",
  ".github/release-please/*manifest.json",
  "**/.release-please-manifest.json",
  "**/*.d.*.ts",
  "**/src-tauri/gen/**",
];

const checkerInputs = ["**/fixtures/**"];

const vendored = ["**/upstream/**"];

export const exempt = [...generated, ...checkerInputs, ...vendored];
