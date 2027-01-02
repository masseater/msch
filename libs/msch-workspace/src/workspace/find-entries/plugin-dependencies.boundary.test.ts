import { layer } from "@effect/vitest";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { usedDependencies } from "./used-dependencies.ts";

/** @hime5 msch.test.plugin-dependencies.fence */
const FENCE = "```";

/** @hime5 msch.test.plugin-dependencies.skill */
const SKILL = `# check

${FENCE}sh
node "\${CLAUDE_PLUGIN_ROOT}/node_modules/@words/cliche/src/cli.mjs" check <file> --preset <paper|chat>
"$CLAUDE_PLUGIN_ROOT/node_modules/direct/cli.mjs"
node node_modules/elsewhere/cli.mjs
${FENCE}

${FENCE}json
{ "path": "\${CLAUDE_PLUGIN_ROOT}/node_modules/shown/cli.mjs" }
${FENCE}

The plugin keeps node_modules/told in mind.
`;

/** @hime5 msch.test.plugin-dependencies.repository */
const REPOSITORY: Readonly<Record<string, string>> = {
  "package.json": `{ "name": "root" }`,
  "pnpm-workspace.yaml": "packages:\n  - plugins/*\n",
  "plugins/words/package.json": `{ "name": "words", "dependencies": { "@words/cliche": "1.0.0", "direct": "1.0.0", "elsewhere": "1.0.0", "shown": "1.0.0", "told": "1.0.0" } }`,
  "plugins/words/skills/check/SKILL.md": SKILL,
  "plugins/idle/package.json": `{ "name": "idle", "dependencies": { "direct": "1.0.0" } }`,
  "plugins/idle/README.md": SKILL,
  "plugins/mod/package.json": `{ "name": "mod", "dependencies": { "quoted": "1.0.0", "@kit/history": "1.0.0", "stale": "1.0.0", "absent": "1.0.0" } }`,
  "plugins/mod/hooks/hooks.json": `{ "modules": ["./register.ts"] }`,
  "plugins/mod/hooks/register.ts": `import { parse } from "./vendor/quoted.js";\nimport { gone } from "./vendor/absent.js";\nexport const register = [parse, gone];\n`,
  "plugins/mod/hooks/output/trim.ts": `import { read } from "../vendor/_kit/history/read.js";\nexport const trim = read;\n`,
  "plugins/mod/hooks/vendor/quoted.js": `export { parse } from "./stale.js";\n`,
  "plugins/mod/hooks/vendor/stale.js": "export const parse = 1;\n",
  "plugins/mod/hooks/vendor/_kit/history/read.js": "export const read = 1;\n",
  "plugins/hook/package.json": `{ "name": "hook", "dependencies": { "quoted": "1.0.0" } }`,
  "plugins/hook/hooks/hooks.json": `{ "hooks": {} }`,
  "plugins/hook/hooks/start.ts": `import { parse } from "./vendor/quoted.js";\nexport const start = parse;\n`,
  "plugins/hook/hooks/vendor/quoted.js": "export const parse = 1;\n",
};

/** @hime5 msch.test.plugin-dependencies.finds */
const findsPluginUses = Effect.gen(function* findsPluginUses() {
  const root = yield* gitRepositoryWith(REPOSITORY);
  const found = yield* usedDependencies(root);

  expect(found).toStrictEqual([
    { directory: "plugins/mod", names: ["@kit/history", "quoted"] },
    { directory: "plugins/words", names: ["@words/cliche", "direct"] },
  ]);
});

/** @hime5 msch.test.plugin-dependencies.companion-file */
interface CompanionFile {
  readonly file: string;
  readonly source: string;
  readonly version: string;
}

const installed = (name: string, version: string): string =>
  `{ "name": "${name}", "version": "${version}" }`;

const companionsIn = Effect.fn(function* companionsIn({ file, source, version }: CompanionFile) {
  const root = yield* gitRepositoryWith({
    "package.json": `{ "name": "root" }`,
    "pnpm-workspace.yaml": "packages:\n  - tools/*\n",
    "tools/sweep/package.json": `{ "name": "sweep", "dependencies": { "fallow": "4.2.0", "fallow-similar-code": "4.2.0" } }`,
    "tools/sweep/node_modules/fallow/package.json": installed("fallow", "4.2.0"),
    "tools/sweep/node_modules/fallow-similar-code/package.json": installed(
      "fallow-similar-code",
      version,
    ),
    [`tools/sweep/${file}`]: source,
  });
  const found = yield* usedDependencies(root);
  return pipe(
    found,
    Arr.flatMap(({ names }) => names),
  );
});

/** @hime5 msch.test.plugin-dependencies.sweep-source */
const SWEEP = `export const args = ["similar-code", "--quiet"];\n`;

/** @hime5 msch.test.plugin-dependencies.companion-cases */
const COMPANION_CASES: readonly (readonly [string, CompanionFile, readonly string[]])[] = [
  [
    "counts when a script passes the command",
    { file: "src/sweep.ts", source: SWEEP, version: "4.2.0" },
    ["fallow-similar-code"],
  ],
  [
    "counts when a task runs the command",
    {
      file: "vite.config.ts",
      source: `export default { run: { tasks: { sweep: "fallow similar-code --quiet" } } };\n`,
      version: "4.2.0",
    },
    ["fallow-similar-code"],
  ],
  [
    "does not count when nothing passes the command",
    { file: "src/sweep.ts", source: `export const args = ["dead-code"];\n`, version: "4.2.0" },
    [],
  ],
  [
    "does not count when only a test names the command",
    { file: "src/sweep.test.ts", source: SWEEP, version: "4.2.0" },
    [],
  ],
  [
    "does not count when fallow would refuse its version",
    { file: "src/sweep.ts", source: SWEEP, version: "4.1.0" },
    [],
  ],
];

layer(fixtureLayer)("dependencies of plugins", (it) => {
  it.effect(
    "finds the packages whose files a skill starts and whose vendored copies a mod imports",
    () => findsPluginUses,
  );

  it.effect.each(COMPANION_CASES)("the companion of fallow %s", ([, companion, expected]) =>
    Effect.gen(function* findsCompanion() {
      const found = yield* companionsIn(companion);

      expect(found).toStrictEqual(expected);
    }),
  );
});
