import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, String as Str, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkSurfaceCallers, surfaceProblems } from "./surface-callers.ts";

/** @hime5 msch.test.surface-callers.workspace Fixture pnpm workspace file that lists libs and tools as workspaces. */
const WORKSPACE = "packages:\n  - libs/*\n  - tools/*\n";

/** @hime5 msch.test.surface-callers.kit Fixture manifest of a private library with a root export, a subpath export and its package.json. */
const KIT = `{ "name": "@fixture/kit", "private": true, "exports": { ".": "./src/index.ts", "./colors": "./src/colors.ts", "./package.json": "./package.json" } }`;

/** @hime5 msch.test.surface-callers.tool Fixture manifest of a private tool that ships a command. */
const TOOL = `{ "name": "@fixture/tool", "private": true, "bin": { "tool": "./bin/tool.ts" } }`;

/** @hime5 msch.test.surface-callers.commands Fixture CLI with a build command taking two flags and a clean command. */
const COMMANDS = Arr.join(
  [
    'import { Command, Flag } from "effect/cli";',
    'const build = Command.make("build", { watch: Flag.Boolean("watch"), out: Flag.String("out") });',
    'const clean = Command.make("clean");',
    'export const tool = Command.make("tool").pipe(Command.withSubcommands([build, clean]));',
    "",
  ],
  "\n",
);

const foundIn = Effect.fn("foundIn")(function* foundIn(contents: Readonly<Record<string, string>>) {
  const root = yield* gitRepositoryWith({ "pnpm-workspace.yaml": WORKSPACE, ...contents });
  const files = yield* RepositoryFiles;
  const problems = yield* checkSurfaceCallers(root);
  const found = pipe(
    problems,
    Arr.map(
      ({ file, line, rule, message }) =>
        `${rule} ${files.relative(root, file)}:${line} ${pipe(message, Str.split(" is "), Arr.headNonEmpty)}`,
    ),
  );
  return Arr.sort(found, Str.Order);
});

/** @hime5 msch.test.surface-callers.reports-exports-nobody-imports Checks that a private export only a README, a test or a dependency entry names is reported. */
const reportsExportsNobodyImports = Effect.gen(function* reportsExportsNobodyImports() {
  const found = yield* foundIn({
    "libs/kit/package.json": KIT,
    "libs/kit/README.md": 'import { red } from "@fixture/kit/colors";\n',
    "libs/kit/src/colors.test.ts": 'import { red } from "@fixture/kit/colors";\n',
    "tools/tool/package.json": `{ "name": "@fixture/tool", "private": true, "dependencies": { "@fixture/kit": "workspace:*" } }`,
  });

  expect(found).toStrictEqual([
    "uncalled-export libs/kit/package.json:1 @fixture/kit",
    "uncalled-export libs/kit/package.json:1 @fixture/kit/colors",
  ]);
});

/** @hime5 msch.test.surface-callers.accepts-imported-exports Checks that exports that code or a stylesheet imports are not reported. */
const acceptsImportedExports = Effect.gen(function* acceptsImportedExports() {
  const found = yield* foundIn({
    "libs/kit/package.json": KIT,
    "tools/tool/package.json": `{ "name": "@fixture/tool", "private": true }`,
    "tools/tool/src/main.ts": 'import { kit } from "@fixture/kit";\n',
    "tools/tool/src/theme.css": "@import '@fixture/kit/colors';\n",
  });

  expect(found).toStrictEqual([]);
});

/** @hime5 msch.test.surface-callers.leaves-published-exports-alone Checks that exports of a published package are not reported from callers in the repository alone. */
const leavesPublishedExportsAlone = Effect.gen(function* leavesPublishedExportsAlone() {
  const found = yield* foundIn({
    "libs/kit/package.json": `{ "name": "@fixture/kit", "exports": { "./colors": "./src/colors.ts" } }`,
  });

  expect(found).toStrictEqual([]);
});

/** @hime5 msch.test.surface-callers.reports-commands-and-flags-nobody-uses Checks that a command and a flag run only by tests or docs are reported while ones a task runs pass. */
const reportsCommandsAndFlagsNobodyUses = Effect.gen(function* reportsCommandsAndFlagsNobodyUses() {
  const found = yield* foundIn({
    "tools/tool/package.json": TOOL,
    "tools/tool/src/app/cli.ts": COMMANDS,
    "tools/tool/src/app/cli.test.ts": 'const run = "tool clean --out dist --watch";\n',
    "tools/tool/README.md": "Run `tool clean` and `tool build --watch`.\n",
    "tools/tool/vite.config.ts":
      'export default { run: { tasks: { build: "tool build --out dist" } } };\n',
  });

  expect(found).toStrictEqual([
    "uncalled-command tools/tool/src/app/cli.ts:3 The command clean",
    "uncalled-flag tools/tool/src/app/cli.ts:2 The flag --watch",
  ]);
});

/** @hime5 msch.test.surface-callers.ignores-commands-declared-in-tests Checks that commands declared inside a test file are not checked. */
const ignoresCommandsDeclaredInTests = Effect.gen(function* ignoresCommandsDeclaredInTests() {
  const found = yield* foundIn({
    "tools/tool/package.json": TOOL,
    "tools/tool/src/app/cli.test.ts": COMMANDS,
  });

  expect(found).toStrictEqual([]);
});

/** @hime5 msch.test.surface-callers.accepts-commands-run-by-tasks-workflows-and-skills Checks that commands run from a task, a workflow or a skill count as used. */
const acceptsCommandsRunByTasksWorkflowsAndSkills = Effect.gen(
  function* acceptsCommandsRunByTasksWorkflowsAndSkills() {
    const found = yield* foundIn({
      "tools/tool/package.json": TOOL,
      "tools/tool/src/app/cli.ts": COMMANDS,
      "tools/tool/vite.config.ts":
        'export default { run: { tasks: { build: "tool build --out dist" } } };\n',
      ".github/workflows/clean.yml": "run: vp exec tool clean\n",
      "skills/build/SKILL.md": "Run `tool build --watch` while editing.\n",
    });

    expect(found).toStrictEqual([]);
  },
);

/** @hime5 msch.test.surface-callers.reads-command-files-as-commands Checks that a bin script runs its command, so only the flag no task passes is reported. */
const readsCommandFilesAsCommands = Effect.gen(function* readsCommandFilesAsCommands() {
  const found = yield* foundIn({
    "tools/tool/package.json": `{ "name": "@fixture/tool", "private": true }`,
    "tools/tool/bin/measure.ts": 'import { run } from "#/app/cli.ts";\n\nrun();\n',
    "tools/tool/src/app/cli.ts":
      'export const measure = Command.make("measure", { rounds: Flag.Int("rounds"), warm: Flag.Boolean("warm") });\n',
    "tools/tool/vite.config.ts":
      'export default { run: { tasks: { measure: "node bin/measure.ts --rounds 3" } } };\n',
  });

  expect(found).toStrictEqual(["uncalled-flag tools/tool/src/app/cli.ts:1 The flag --warm"]);
});

/** @hime5 msch.test.surface-callers.published-tool Fixture manifest of a published tool with a command and a subpath export. */
const PUBLISHED_TOOL = `{ "name": "@fixture/tool", "bin": { "tool": "./bin/tool.ts" }, "exports": { "./colors": "./src/colors.ts" } }`;

const publishedFoundWith = Effect.fn("publishedFoundWith")(function* publishedFoundWith(
  callers: readonly { readonly file: string; readonly text: string }[],
) {
  const root = yield* gitRepositoryWith({
    "pnpm-workspace.yaml": WORKSPACE,
    "tools/tool/package.json": PUBLISHED_TOOL,
    "tools/tool/src/app/cli.ts": COMMANDS,
  });
  const files = yield* RepositoryFiles;
  const problems = yield* surfaceProblems(root, { reach: "published", callers });
  const found = pipe(
    problems,
    Arr.map(({ file, rule }) => `${rule} ${files.relative(root, file)}`),
  );
  return Arr.sort(found, Str.Order);
});

/** @hime5 msch.test.surface-callers.looks-up-published-callers-elsewhere Checks that a published surface used from other repositories is not reported. */
const looksUpPublishedCallersElsewhere = Effect.gen(function* looksUpPublishedCallersElsewhere() {
  const found = yield* publishedFoundWith([
    { file: "owner/site/vite.config.ts", text: 'build: "tool build --out dist --watch"\n' },
    { file: "owner/site/src/theme.css", text: '@import "@fixture/tool/colors";\n' },
    { file: "owner/notes/skills/clean/SKILL.md", text: "Run `tool clean`.\n" },
  ]);

  expect(found).toStrictEqual([]);
});

/** @hime5 msch.test.surface-callers.reports-published-surface-nobody-uses Checks that published commands, flags and exports no outside caller uses are reported. */
const reportsPublishedSurfaceNobodyUses = Effect.gen(function* reportsPublishedSurfaceNobodyUses() {
  const found = yield* publishedFoundWith([
    { file: "owner/site/vite.config.ts", text: 'build: "tool build --out dist"\n' },
  ]);

  expect(found).toStrictEqual([
    "uncalled-command tools/tool/src/app/cli.ts",
    "uncalled-export tools/tool/package.json",
    "uncalled-flag tools/tool/src/app/cli.ts",
  ]);
});

/** @hime5 msch.test.surface-callers.root-command Fixture module whose single command runs directly as the program. */
const ROOT_COMMAND = Arr.join(
  [
    'import { Command, Flag } from "effect/cli";',
    'const command = Command.make("tool-archive", { platform: Flag.String("platform") });',
    "export const runArchive = () => Command.run(command, { version: VERSION });",
    "",
  ],
  "\n",
);

/** @hime5 msch.test.surface-callers.takes-a-run-command-as-the-program-itself Checks that a command handed to Command.run is invoked as the bin itself, so its flags count as used. */
const takesARunCommandAsTheProgramItself = Effect.gen(
  function* takesARunCommandAsTheProgramItself() {
    const found = yield* foundIn({
      "tools/tool/package.json": `{ "name": "@fixture/tool", "private": true }`,
      "tools/tool/bin/archive.ts":
        'import { runArchive } from "#/app/archive.ts";\n\nrunArchive();\n',
      "tools/tool/src/app/archive.ts": ROOT_COMMAND,
      "tools/tool/vite.config.ts":
        'export default { run: { tasks: { archive: "node bin/archive.ts --platform linux" } } };\n',
    });

    expect(found).toStrictEqual([]);
  },
);

/** @hime5 msch.test.surface-callers.piped-root-command Same fixture module with the command run through pipe instead of a direct call. */
const PIPED_ROOT_COMMAND = Str.replace(
  "Command.run(command, { version: VERSION })",
  "command.pipe(Command.run({ version: VERSION }))",
)(ROOT_COMMAND);

/** @hime5 msch.test.surface-callers.takes-a-piped-run-command-as-the-program-itself Checks that a command run through pipe is also invoked as the bin itself. */
const takesAPipedRunCommandAsTheProgramItself = Effect.gen(
  function* takesAPipedRunCommandAsTheProgramItself() {
    const found = yield* foundIn({
      "tools/tool/package.json": `{ "name": "@fixture/tool", "private": true }`,
      "tools/tool/bin/archive.ts":
        'import { runArchive } from "#/app/archive.ts";\n\nrunArchive();\n',
      "tools/tool/src/app/archive.ts": PIPED_ROOT_COMMAND,
      "tools/tool/vite.config.ts":
        'export default { run: { tasks: { archive: "node bin/archive.ts --platform linux" } } };\n',
    });

    expect(found).toStrictEqual([]);
  },
);

/** @hime5 msch.test.surface-callers.reads-installed-skills Checks that skills installed under an ignored folder still count as callers. */
const readsInstalledSkills = Effect.gen(function* readsInstalledSkills() {
  const found = yield* foundIn({
    ".gitignore": ".agents/skills/*\n",
    ".agents/skills/build/SKILL.md": "Run `tool build --watch --out dist` and `tool clean`.\n",
    "tools/tool/package.json": TOOL,
    "tools/tool/src/app/cli.ts": COMMANDS,
  });

  expect(found).toStrictEqual([]);
});

/** @hime5 msch.test.surface-callers.skips-packages-without-a-command Checks that a package with no bin is not checked for unused commands. */
const skipsPackagesWithoutACommand = Effect.gen(function* skipsPackagesWithoutACommand() {
  const found = yield* foundIn({
    "libs/kit/package.json": `{ "name": "@fixture/kit" }`,
    "libs/kit/src/cli.ts": COMMANDS,
  });

  expect(found).toStrictEqual([]);
});

layer(fixtureLayer)("checkSurfaceCallers", (it) => {
  it.effect(
    "reports a private export that only a README, a test or a dependency entry names",
    () => reportsExportsNobodyImports,
  );

  it.effect("accepts exports that code or a stylesheet imports", () => acceptsImportedExports);

  it.effect(
    "leaves the exports of a published package alone, because its importers are elsewhere",
    () => leavesPublishedExportsAlone,
  );
});

layer(fixtureLayer)("checkSurfaceCallers on commands", (it) => {
  it.effect(
    "reports a command and a flag that only a README or a test uses",
    () => reportsCommandsAndFlagsNobodyUses,
  );

  it.effect(
    "accepts commands and flags that a task, a workflow or a skill uses",
    () => acceptsCommandsRunByTasksWorkflowsAndSkills,
  );

  it.effect(
    "takes a file in bin as a command, so its own name needs no caller but its flags do",
    () => readsCommandFilesAsCommands,
  );

  it.effect(
    "counts the callers in the owner's other repositories for a published package",
    () => looksUpPublishedCallersElsewhere,
  );

  it.effect(
    "reports what a published package offers and no repository uses",
    () => reportsPublishedSurfaceNobodyUses,
  );

  it.effect(
    "takes the command a module runs as the program itself, which its file's callers already run",
    () => takesARunCommandAsTheProgramItself,
  );

  it.effect(
    "takes a command piped into Command.run as the program itself",
    () => takesAPipedRunCommandAsTheProgramItself,
  );

  it.effect(
    "counts the skills that vp install puts in .agents/skills, though git ignores them",
    () => readsInstalledSkills,
  );

  it.effect(
    "skips declarations in a package that has no command of its own",
    () => skipsPackagesWithoutACommand,
  );
});

layer(fixtureLayer)("checkSurfaceCallers on test files", (it) => {
  it.effect(
    "ignores commands and flags that a test declares",
    () => ignoresCommandsDeclaredInTests,
  );
});
