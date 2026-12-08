import { baseName } from "@r_masseater/path-kit";
import { problemInFile } from "@r_masseater/repo-kit/problem";
import type { RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Record as Rec, Schema, String as Str, pipe } from "effect";

/**
 * Extensions that mark a file as a shell script.
 * @hime5 msch.shell-scripts.shell-file
 */
const SHELL_FILE = /\.(?:sh|bash|zsh|ksh|fish|command)$/u;

/**
 * Shebang lines that run a file with sh, bash, zsh, ksh, dash or fish, for scripts without an
 * extension.
 * @hime5 msch.shell-scripts.shell-shebang
 */
const SHELL_SHEBANG = /^#!\S*(?:\/|\s)(?:env\s+)?(?:-\S+\s+)*(?:ba|z|k|da)?sh\b|^#!\S*fish\b/u;

/**
 * Detects whether a file name has any extension, since only extensionless files are checked for a
 * shebang.
 * @hime5 msch.shell-scripts.extension
 */
const EXTENSION = /\.[^./]+$/u;

/**
 * Claude Code project settings, whose SessionStart hooks may run shell scripts.
 * @hime5 msch.shell-scripts.settings-file
 */
const SETTINGS_FILE = ".claude/settings.json";

/**
 * Hook configuration of a Claude Code plugin.
 * @hime5 msch.shell-scripts.plugin-hooks
 */
const PLUGIN_HOOKS = /(?:^|\/)hooks\/hooks\.json$/u;

/**
 * Placeholder for the plugin directory in plugin hook commands, replaced to find the scripts they
 * run.
 * @hime5 msch.shell-scripts.plugin-root
 */
const PLUGIN_ROOT = /\$\{CLAUDE_PLUGIN_ROOT\}/gu;

/**
 * How many files are read at once when looking for shell scripts and hook commands.
 * @hime5 msch.shell-scripts.read-concurrency
 */
const READ_CONCURRENCY = 64;

/**
 * Rule reported for a shell script the repository keeps.
 * @hime5 msch.shell-scripts.rule
 */
const RULE: RuleName = "shell-script";

/**
 * Explains moving the script's work to TypeScript and names the hook scripts that may stay shell.
 * @hime5 msch.shell-scripts.message
 */
const MESSAGE =
  "is a shell script. Do the work in TypeScript as a Vite+ task in vite.config.ts, a test, or the tool's own hook, and delete this file. Only a SessionStart hook in .claude/settings.json, which installs the toolchain, and a script that a plugin's hooks/hooks.json runs to provide the plugin's dependencies before its TypeScript can load stay shell scripts.";

/** One hook entry with the command and arguments it runs. */
const HookSchema = Schema.Struct({
  command: Schema.optional(Schema.String),
  args: Schema.String.pipe(Schema.Array, Schema.optional),
});

/** Hook matcher entry holding the hooks it runs. */
const MatcherSchema = Schema.Struct({ hooks: Schema.Array(HookSchema) });

/** Hook section of Claude Code settings, read only for its SessionStart matchers. */
const HooksSchema = Schema.Struct({
  SessionStart: MatcherSchema.pipe(Schema.Array, Schema.optional),
});

/** Part of Claude Code settings that holds hooks. */
const SettingsSchema = Schema.Struct({ hooks: Schema.optional(HooksSchema) });

/** Parses Claude Code settings JSON, giving nothing when it does not fit. */
const decodeSettings = Schema.decodeOption(Schema.fromJsonString(SettingsSchema));

/** Plugin hooks file mapping each event to its matchers. */
const PluginHooksSchema = Schema.Struct({
  hooks: Schema.Record(Schema.String, Schema.Array(MatcherSchema)),
});

/** Parses a plugin hooks file, giving nothing when it does not fit. */
const decodePluginHooks = Schema.decodeOption(Schema.fromJsonString(PluginHooksSchema));

/** A decoded hook entry. */
type Hook = typeof HookSchema.Type;

/** A decoded hook matcher. */
type Matcher = typeof MatcherSchema.Type;

/**
 * Empty list used when a hook has no command or a file does not decode.
 * @hime5 msch.shell-scripts.no-text
 */
const NO_TEXT: readonly string[] = [];

/** Command and arguments of a hook as the texts that may name a script. */
const commandText = ({ command, args }: Hook): readonly string[] => [
  ...Option.toArray(Option.fromUndefinedOr(command)),
  ...pipe(
    Option.fromUndefinedOr(args),
    Option.getOrElse(() => NO_TEXT),
  ),
];

/** Command texts of every hook under a matcher. */
const matcherText = ({ hooks }: Matcher): readonly string[] =>
  pipe(
    hooks,
    Arr.flatMap((hook) => commandText(hook)),
  );

/** Command texts of the SessionStart hooks in Claude Code settings. */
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

/** Plugin directory that holds a hooks file. */
const pluginRootOf = (hooksFile: string): string => Str.replace(PLUGIN_HOOKS, "")(hooksFile);

/** Command texts of every hook in a plugin hooks file, whatever its event. */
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

/**
 * Plugin hook commands with the plugin root placeholder resolved to the repository-relative plugin
 * directory.
 */
const pluginCommands = (hooksFile: string, source: string): readonly string[] => {
  const root = pluginRootOf(hooksFile);
  return pipe(
    everyHookCommand(source),
    Arr.map((text) => Str.replaceAll(PLUGIN_ROOT, root)(text)),
    Arr.map((text) => Str.replace(/^\//u, "")(text)),
  );
};

/** Tells whether a file's base name has an extension. */
const hasExtension = (name: string): boolean => EXTENSION.test(baseName(name));

/** Hook commands of every plugin in the repository, whose scripts provide plugin dependencies. */
const pluginSessionStarts = Effect.fn("pluginSessionStarts")(function* pluginSessionStarts(
  root: string,
  names: readonly string[],
) {
  const files = yield* RepositoryFiles;
  const commands = yield* Effect.forEach(
    pipe(
      names,
      Arr.filter((name) => PLUGIN_HOOKS.test(name)),
    ),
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

/**
 * Commands that may run shell scripts legitimately: project SessionStart hooks and plugin hooks.
 */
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

/** Tells whether any hook command names a file. */
const runsIn =
  (commands: readonly string[]) =>
  (name: string): boolean =>
    pipe(commands, Arr.some(Str.includes(name)));

/**
 * Repository files that hooks run, which are allowed to stay shell scripts.
 * @internal
 */
export const sessionStartScripts = Effect.fn("sessionStartScripts")(function* sessionStartScripts(
  root: string,
) {
  const files = yield* RepositoryFiles;
  const names = yield* files.ownedFiles(root);
  const commands = yield* hookCommands(root, names);
  return pipe(names, Arr.filter(runsIn(commands)));
});

/**
 * Reports every shell script in the repository except those run by SessionStart or plugin hooks.
 * @internal
 */
export const checkShellScripts = Effect.fn("checkShellScripts")(function* checkShellScripts(
  root: string,
) {
  const files = yield* RepositoryFiles;
  const names = yield* files.ownedFiles(root);
  const commands = yield* hookCommands(root, names);
  const isSessionStartHook = runsIn(commands);
  const isShell = (name: string): Effect.Effect<boolean> => {
    const file = files.join(root, name);
    if (SHELL_FILE.test(name)) {
      return files.exists(file);
    }
    if (hasExtension(name)) {
      return Effect.succeed(false);
    }
    return files
      .readFile(file)
      .pipe(Effect.map(Option.exists((source) => SHELL_SHEBANG.test(source))));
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
