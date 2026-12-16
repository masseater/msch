import { baseName } from "@r_masseater/quinvaro/path";
import { problemInFile } from "@r_masseater/repo-kit/problem";
import type { RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Record as Rec, Schema, String as Str, pipe } from "effect";
import { extname } from "pathe";

import { shebangTokens } from "#/text-position.ts";

/** @hime5 msch.shell-scripts.shell-extensions */
const SHELL_EXTENSIONS = new Set([".sh", ".bash", ".zsh", ".ksh", ".fish", ".command"]);

/** @hime5 msch.shell-scripts.shell-interpreters */
const SHELL_INTERPRETERS = new Set(["sh", "bash", "zsh", "ksh", "dash", "fish"]);

/** @hime5 msch.shell-scripts.settings-file */
const SETTINGS_FILE = ".claude/settings.json";

/** @hime5 msch.shell-scripts.plugin-hooks */
const PLUGIN_HOOKS = "hooks/hooks.json";

/** @hime5 msch.shell-scripts.plugin-hooks-suffix */
const PLUGIN_HOOKS_SUFFIX = `/${PLUGIN_HOOKS}`;

/** @hime5 msch.shell-scripts.plugin-root */
const PLUGIN_ROOT = `\${CLAUDE_PLUGIN_ROOT}`;

/** @hime5 msch.shell-scripts.start */
const START = 0;

/** @hime5 msch.shell-scripts.slash */
const SLASH = "/";

/** @hime5 msch.shell-scripts.read-concurrency */
const READ_CONCURRENCY = 64;

/** @hime5 msch.shell-scripts.rule */
const RULE: RuleName = "shell-script";

/** @hime5 msch.shell-scripts.message */
const MESSAGE =
  "is a shell script. Do the work in TypeScript as a Vite+ task in vite.config.ts, a test, or the tool's own hook, and delete this file. Only a SessionStart hook in .claude/settings.json, which installs the toolchain, and a script that a plugin's hooks/hooks.json runs to provide the plugin's dependencies before its TypeScript can load stay shell scripts.";

/** @hime5 msch.shell-scripts.hook-schema */
const HookSchema = Schema.Struct({
  command: Schema.optional(Schema.String),
  args: Schema.String.pipe(Schema.Array, Schema.optional),
});

/** @hime5 msch.shell-scripts.matcher-schema */
const MatcherSchema = Schema.Struct({ hooks: Schema.Array(HookSchema) });

/** @hime5 msch.shell-scripts.hooks-schema */
const HooksSchema = Schema.Struct({
  SessionStart: MatcherSchema.pipe(Schema.Array, Schema.optional),
});

/** @hime5 msch.shell-scripts.settings-schema */
const SettingsSchema = Schema.Struct({ hooks: Schema.optional(HooksSchema) });

const decodeSettings = Schema.decodeOption(Schema.fromJsonString(SettingsSchema));

/** @hime5 msch.shell-scripts.plugin-hooks-schema */
const PluginHooksSchema = Schema.Struct({
  hooks: Schema.Record(Schema.String, Schema.Array(MatcherSchema)),
});

const decodePluginHooks = Schema.decodeOption(Schema.fromJsonString(PluginHooksSchema));

type Hook = typeof HookSchema.Type;

type Matcher = typeof MatcherSchema.Type;

/** @hime5 msch.shell-scripts.no-text */
const NO_TEXT: readonly string[] = [];

const isShellFile = (name: string): boolean => SHELL_EXTENSIONS.has(extname(name));

const isShellShebang = (source: string): boolean =>
  Option.exists(shebangTokens(source), (tokens) =>
    pipe(
      tokens,
      Arr.filter((token) => !Str.startsWith("-")(token)),
      Arr.map(baseName),
      Arr.some((token) => SHELL_INTERPRETERS.has(token)),
    ),
  );

const isPluginHooks = (name: string): boolean =>
  name === PLUGIN_HOOKS || Str.endsWith(PLUGIN_HOOKS_SUFFIX)(name);

const commandText = ({ command, args }: Hook): readonly string[] => [
  ...Option.toArray(Option.fromUndefinedOr(command)),
  ...pipe(
    Option.fromUndefinedOr(args),
    Option.getOrElse(() => NO_TEXT),
  ),
];

const matcherText = ({ hooks }: Matcher): readonly string[] =>
  pipe(
    hooks,
    Arr.flatMap((hook) => commandText(hook)),
  );

const sessionStartCommands = (source: string): readonly string[] => {
  const matchers = pipe(
    decodeSettings(source),
    Option.flatMap(({ hooks }) => Option.fromUndefinedOr(hooks)),
    Option.flatMap(({ SessionStart }) => Option.fromUndefinedOr(SessionStart)),
  );
  return pipe(
    matchers,
    Option.map(Arr.flatMap((matcher) => matcherText(matcher))),
    Option.getOrElse(() => NO_TEXT),
  );
};

const pluginRootOf = (hooksFile: string): string => {
  if (hooksFile === PLUGIN_HOOKS) {
    return "";
  }
  if (Str.endsWith(PLUGIN_HOOKS_SUFFIX)(hooksFile)) {
    return Str.slice(START, -PLUGIN_HOOKS_SUFFIX.length)(hooksFile);
  }
  return hooksFile;
};

const everyHookCommand = (source: string): readonly string[] =>
  pipe(
    decodePluginHooks(source),
    Option.map(({ hooks }) =>
      pipe(
        Rec.values(hooks),
        Arr.flatten,
        Arr.flatMap((matcher) => matcherText(matcher)),
      ),
    ),
    Option.getOrElse(() => NO_TEXT),
  );

const stripLeadingSlash = (text: string): string => {
  if (Str.startsWith(SLASH)(text)) {
    return Str.slice(SLASH.length)(text);
  }
  return text;
};

const pluginCommands = (hooksFile: string, source: string): readonly string[] => {
  const root = pluginRootOf(hooksFile);
  return pipe(
    everyHookCommand(source),
    Arr.map((text) => Str.replaceAll(PLUGIN_ROOT, root)(text)),
    Arr.map(stripLeadingSlash),
  );
};

const hasExtension = (name: string): boolean => Str.isNonEmpty(extname(baseName(name)));

const pluginSessionStarts = Effect.fn("pluginSessionStarts")(function* pluginSessionStarts(
  root: string,
  names: readonly string[],
) {
  const files = yield* RepositoryFiles;
  const commands = yield* Effect.forEach(
    pipe(names, Arr.filter(isPluginHooks)),
    (name) =>
      files.readFile(files.join(root, name)).pipe(
        Effect.map((source) =>
          pipe(
            source,
            Option.map((text) => pluginCommands(name, text)),
            Option.getOrElse(() => NO_TEXT),
          ),
        ),
      ),
    { concurrency: READ_CONCURRENCY },
  );
  return Arr.flatten(commands);
});

const hookCommands = Effect.fn("hookCommands")(function* hookCommands(
  root: string,
  names: readonly string[],
) {
  const files = yield* RepositoryFiles;
  const settings = yield* files.readFile(files.join(root, SETTINGS_FILE));
  const pluginHooks = yield* pluginSessionStarts(root, names);
  return [
    ...pipe(
      settings,
      Option.map(sessionStartCommands),
      Option.getOrElse(() => NO_TEXT),
    ),
    ...pluginHooks,
  ];
});

const runsIn =
  (commands: readonly string[]) =>
  (name: string): boolean =>
    pipe(commands, Arr.some(Str.includes(name)));

/** @internal */
export const sessionStartScripts = Effect.fn("sessionStartScripts")(function* sessionStartScripts(
  root: string,
) {
  const files = yield* RepositoryFiles;
  const names = yield* files.ownedFiles(root);
  const commands = yield* hookCommands(root, names);
  return pipe(names, Arr.filter(runsIn(commands)));
});

/** @internal */
export const checkShellScripts = Effect.fn("checkShellScripts")(function* checkShellScripts(
  root: string,
) {
  const files = yield* RepositoryFiles;
  const names = yield* files.ownedFiles(root);
  const commands = yield* hookCommands(root, names);
  const isSessionStartHook = runsIn(commands);
  const isShell = (name: string): Effect.Effect<boolean> => {
    const file = files.join(root, name);
    if (isShellFile(name)) {
      return files.exists(file);
    }
    if (hasExtension(name)) {
      return Effect.succeed(false);
    }
    return files.readFile(file).pipe(Effect.map(Option.exists(isShellShebang)));
  };
  const candidates = pipe(
    names,
    Arr.filter((name) => !isSessionStartHook(name)),
  );
  const shell = yield* Effect.filter(candidates, isShell, { concurrency: READ_CONCURRENCY });
  return pipe(
    shell,
    Arr.map((name) => problemInFile(RULE)(files.join(root, name), MESSAGE)),
  );
});
