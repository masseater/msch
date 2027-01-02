import { layer } from "@effect/vitest";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Effect } from "effect";
import { expect } from "vite-plus/test";

import { launchedEntries } from "./launched-entries.ts";

/** @hime5 msch.test.launched-entries.hooks */
const HOOKS = `{
  "modules": ["./register.ts"],
  "hooks": {
    "SessionStart": [
      {
        "hooks": [
          { "type": "command", "command": "sh", "args": ["\${CLAUDE_PLUGIN_ROOT}/hooks/install-deps.sh", "../scripts/start.ts"] }
        ]
      }
    ]
  }
}
`;

/** @hime5 msch.test.launched-entries.manifest */
const MANIFEST = `{
  "name": "tools",
  "mcpServers": {
    "search": { "command": "sh", "args": ["\${CLAUDE_PLUGIN_ROOT}/hooks/install-deps.sh", "./server.ts"] }
  }
}
`;

/** @hime5 msch.test.launched-entries.skill */
const SKILL = `---
name: sweep
description: Use when sweeping.
---

Run \`node \${CLAUDE_SKILL_DIR}/scripts/sweep.ts\`, then read [the checks](scripts/assert.ts) and [the rule](../../hooks/unused.ts).

\`\`\`sh
node <skill directory>/scripts/report.ts
node \${CLAUDE_SKILL_DIR}/scripts/missing.ts
\`\`\`
`;

/** @hime5 msch.test.launched-entries.finds */
const findsWhatPluginsAndSkillsStart = Effect.gen(function* findsWhatPluginsAndSkillsStart() {
  const root = yield* gitRepositoryWith({
    "plugins/tools/.claude-plugin/plugin.json": MANIFEST,
    "plugins/tools/hooks/hooks.json": HOOKS,
    "plugins/tools/hooks/register.ts": "export {};\n",
    "plugins/tools/hooks/server.ts": "export {};\n",
    "plugins/tools/scripts/start.ts": "export {};\n",
    "plugins/tools/hooks/unused.ts": "export {};\n",
    "plugins/tools/skills/sweep/SKILL.md": SKILL,
    "plugins/tools/skills/sweep/scripts/sweep.ts": "export {};\n",
    "plugins/tools/skills/sweep/scripts/assert.ts": "export {};\n",
    "plugins/tools/skills/sweep/scripts/report.ts": "export {};\n",
  });
  const found = yield* launchedEntries(root);

  expect(found).toStrictEqual([
    "plugins/tools/hooks/register.ts",
    "plugins/tools/hooks/server.ts",
    "plugins/tools/scripts/start.ts",
    "plugins/tools/skills/sweep/scripts/assert.ts",
    "plugins/tools/skills/sweep/scripts/sweep.ts",
  ]);
});

/** @hime5 msch.test.launched-entries.tasks */
const findsWhatTasksStart = Effect.gen(function* findsWhatTasksStart() {
  const root = yield* gitRepositoryWith({
    "package.json": '{ "name": "acme", "private": true }\n',
    "pnpm-workspace.yaml": "packages:\n  - tools/*\n",
    "vite.config.ts": 'export default { run: { tasks: { top: "node ./bin/top.ts" } } };\n',
    "bin/top.ts": "export {};\n",
    "tools/kit/package.json":
      '{ "name": "kit", "private": true, "bin": { "kit": "./bin/kit.ts" } }\n',
    "tools/kit/vite.config.ts": `export default {
  run: {
    tasks: {
      seed: { command: "node bin/seed.ts --all", cache: false },
      check: ["vp exec node bin/check.ts", "vp lint bin/unused.ts"],
      kit: "node bin/kit.ts",
    },
  },
};
`,
    "tools/kit/bin/seed.ts": "export {};\n",
    "tools/kit/bin/check.ts": "export {};\n",
    "tools/kit/bin/kit.ts": "export {};\n",
    "tools/kit/bin/unused.ts": "export {};\n",
  });
  const found = yield* launchedEntries(root);

  expect(found).toStrictEqual(["bin/top.ts", "tools/kit/bin/check.ts", "tools/kit/bin/seed.ts"]);
});

/** @hime5 msch.test.launched-entries.nothing */
const findsNothingWithoutPlugins = Effect.gen(function* findsNothingWithoutPlugins() {
  const root = yield* gitRepositoryWith({ "src/index.ts": "export {};\n" });
  const found = yield* launchedEntries(root);

  expect(found).toStrictEqual([]);
});

layer(fixtureLayer)("launchedEntries", (it) => {
  it.effect(
    "finds the scripts that hooks, MCP servers and SKILL.md commands start, and no file outside the skill that SKILL.md links",
    () => findsWhatPluginsAndSkillsStart,
  );

  it.effect(
    "finds the scripts that Node.js starts in a task and that no package.json names",
    () => findsWhatTasksStart,
  );

  it.effect(
    "finds nothing in a repository without plugins or skills",
    () => findsNothingWithoutPlugins,
  );
});
