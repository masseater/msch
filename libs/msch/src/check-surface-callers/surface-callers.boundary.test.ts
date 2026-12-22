import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, String as Str, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkSurfaceCallers, surfaceProblems } from "./surface-callers.ts";

/** @hime5 msch.test.surface-callers.workspace */
const WORKSPACE = "packages:\n  - libs/*\n  - tools/*\n";

/** @hime5 msch.test.surface-callers.kit */
const KIT = `{ "name": "@fixture/kit", "private": true, "exports": { ".": "./src/index.ts", "./colors": "./src/colors.ts", "./package.json": "./package.json" } }`;

/** @hime5 msch.test.surface-callers.tool */
const TOOL = `{ "name": "@fixture/tool", "private": true, "bin": { "tool": "./bin/tool.ts" } }`;

/** @hime5 msch.test.surface-callers.commands */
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

const foundIn = Effect.fn(function* foundIn(contents: Readonly<Record<string, string>>) {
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

/** @hime5 msch.test.surface-callers.reports-exports-nobody-imports */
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

/** @hime5 msch.test.surface-callers.accepts-imported-exports */
const acceptsImportedExports = Effect.gen(function* acceptsImportedExports() {
  const found = yield* foundIn({
    "libs/kit/package.json": KIT,
    "tools/tool/package.json": `{ "name": "@fixture/tool", "private": true }`,
    "tools/tool/src/main.ts": 'import { kit } from "@fixture/kit";\n',
    "tools/tool/src/theme.css": "@import '@fixture/kit/colors';\n",
  });

  expect(found).toStrictEqual([]);
});

/** @hime5 msch.test.surface-callers.leaves-published-exports-alone */
const leavesPublishedExportsAlone = Effect.gen(function* leavesPublishedExportsAlone() {
  const found = yield* foundIn({
    "libs/kit/package.json": `{ "name": "@fixture/kit", "exports": { "./colors": "./src/colors.ts" } }`,
  });

  expect(found).toStrictEqual([]);
});

/** @hime5 msch.test.surface-callers.takes-started-commands-as-entries */
const takesStartedCommandsAsEntries = Effect.gen(function* takesStartedCommandsAsEntries() {
  const found = yield* foundIn({
    "tools/tool/package.json": `{ "name": "@fixture/tool", "private": true }`,
    "tools/tool/bin/sync.ts": 'start(manifest, import("#/sync-command.ts"));\n',
    "tools/tool/src/sync-command.ts": 'export const command = Command.make("sync-all");\n',
  });

  expect(found).toStrictEqual([]);
});

/** @hime5 msch.test.surface-callers.reports-commands-and-flags-nobody-uses */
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

/** @hime5 msch.test.surface-callers.ignores-commands-declared-in-tests */
const ignoresCommandsDeclaredInTests = Effect.gen(function* ignoresCommandsDeclaredInTests() {
  const found = yield* foundIn({
    "tools/tool/package.json": TOOL,
    "tools/tool/src/app/cli.test.ts": COMMANDS,
  });

  expect(found).toStrictEqual([]);
});

/** @hime5 msch.test.surface-callers.accepts-commands-run-by-tasks-workflows-and-skills */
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

/** @hime5 msch.test.surface-callers.reads-command-files-as-commands */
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

/** @hime5 msch.test.surface-callers.published-tool */
const PUBLISHED_TOOL = `{ "name": "@fixture/tool", "bin": { "tool": "./bin/tool.ts" }, "exports": { "./colors": "./src/colors.ts" } }`;

const publishedFoundWith = Effect.fn(function* publishedFoundWith(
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

/** @hime5 msch.test.surface-callers.looks-up-published-callers-elsewhere */
const looksUpPublishedCallersElsewhere = Effect.gen(function* looksUpPublishedCallersElsewhere() {
  const found = yield* publishedFoundWith([
    { file: "owner/site/vite.config.ts", text: 'build: "tool build --out dist --watch"\n' },
    { file: "owner/site/src/theme.css", text: '@import "@fixture/tool/colors";\n' },
    { file: "owner/notes/skills/clean/SKILL.md", text: "Run `tool clean`.\n" },
  ]);

  expect(found).toStrictEqual([]);
});

/** @hime5 msch.test.surface-callers.reports-published-surface-nobody-uses */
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

/** @hime5 msch.test.surface-callers.root-command */
const ROOT_COMMAND = Arr.join(
  [
    'import { Command, Flag } from "effect/cli";',
    'const command = Command.make("tool-archive", { platform: Flag.String("platform") });',
    "export const runArchive = () => Command.run(command, { version: VERSION });",
    "",
  ],
  "\n",
);

/** @hime5 msch.test.surface-callers.takes-a-run-command-as-the-program-itself */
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

/** @hime5 msch.test.surface-callers.piped-root-command */
const PIPED_ROOT_COMMAND = Str.replace(
  "Command.run(command, { version: VERSION })",
  "command.pipe(Command.run({ version: VERSION }))",
)(ROOT_COMMAND);

/** @hime5 msch.test.surface-callers.takes-a-piped-run-command-as-the-program-itself */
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

/** @hime5 msch.test.surface-callers.reads-installed-skills */
const readsInstalledSkills = Effect.gen(function* readsInstalledSkills() {
  const found = yield* foundIn({
    ".gitignore": ".agents/skills/*\n",
    ".agents/skills/build/SKILL.md": "Run `tool build --watch --out dist` and `tool clean`.\n",
    "tools/tool/package.json": TOOL,
    "tools/tool/src/app/cli.ts": COMMANDS,
  });

  expect(found).toStrictEqual([]);
});

/** @hime5 msch.test.surface-callers.skips-packages-without-a-command */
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
    "takes the command that start receives as an entry, whatever its name",
    () => takesStartedCommandsAsEntries,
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
});

layer(fixtureLayer)("checkSurfaceCallers on started programs", (it) => {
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
