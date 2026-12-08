import { baseName } from "@r_masseater/path-kit";
import { problemInFile } from "@r_masseater/repo-kit/problem";
import type { RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Record as Rec, Schema, String as Str, pipe } from "effect";

/** @hime5 msch.shell-scripts.shell-file Extensions that mark a file as a shell script. */
const SHELL_FILE = /\.(?:sh|bash|zsh|ksh|fish|command)$/u;

/** @hime5 msch.shell-scripts.shell-shebang Shebang lines that run a file with sh, bash, zsh, ksh, dash or fish, for scripts without an extension. */
const SHELL_SHEBANG = /^#!\S*(?:\/|\s)(?:env\s+)?(?:-\S+\s+)*(?:ba|z|k|da)?sh\b|^#!\S*fish\b/u;

/** @hime5 msch.shell-scripts.extension Detects whether a file name has any extension, since only extensionless files are checked for a shebang. */
const EXTENSION = /\.[^./]+$/u;

/** @hime5 msch.shell-scripts.settings-file Claude Code project settings, whose SessionStart hooks may run shell scripts. */
const SETTINGS_FILE = ".claude/settings.json";

/** @hime5 msch.shell-scripts.plugin-hooks Hook configuration of a Claude Code plugin. */
const PLUGIN_HOOKS = /(?:^|\/)hooks\/hooks\.json$/u;

/** @hime5 msch.shell-scripts.plugin-root Placeholder for the plugin directory in plugin hook commands, replaced to find the scripts they run. */
const PLUGIN_ROOT = /\$\{CLAUDE_PLUGIN_ROOT\}/gu;

/** @hime5 msch.shell-scripts.read-concurrency How many files are read at once when looking for shell scripts and hook commands. */
const READ_CONCURRENCY = 64;

/** @hime5 msch.shell-scripts.rule Rule reported for a shell script the repository keeps. */
const RULE: RuleName = "shell-script";

/** @hime5 msch.shell-scripts.message Explains moving the script's work to TypeScript and names the hook scripts that may stay shell. */
const MESSAGE =
  "is a shell script. Do the work in TypeScript as a Vite+ task in vite.config.ts, a test, or the tool's own hook, and delete this file. Only a SessionStart hook in .claude/settings.json, which installs the toolchain, and a script that a plugin's hooks/hooks.json runs to provide the plugin's dependencies before its TypeScript can load stay shell scripts.";

const HookSchema = Schema.Struct({
  command: Schema.optional(Schema.String),
  args: Schema.String.pipe(Schema.Array, Schema.optional),
});

const MatcherSchema = Schema.Struct({ hooks: Schema.Array(HookSchema) });

const HooksSchema = Schema.Struct({
  SessionStart: MatcherSchema.pipe(Schema.Array, Schema.optional),
});

const SettingsSchema = Schema.Struct({ hooks: Schema.optional(HooksSchema) });

const decodeSettings = Schema.decodeOption(Schema.fromJsonString(SettingsSchema));

const PluginHooksSchema = Schema.Struct({
  hooks: Schema.Record(Schema.String, Schema.Array(MatcherSchema)),
});

const decodePluginHooks = Schema.decodeOption(Schema.fromJsonString(PluginHooksSchema));

type Hook = typeof HookSchema.Type;

type Matcher = typeof MatcherSchema.Type;

/** @hime5 msch.shell-scripts.no-text Empty list used when a hook has no command or a file does not decode. */
const NO_TEXT: readonly string[] = [];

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

const pluginRootOf = (hooksFile: string): string => Str.replace(PLUGIN_HOOKS, "")(hooksFile);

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

const pluginCommands = (hooksFile: string, source: string): readonly string[] => {
  const root = pluginRootOf(hooksFile);
  return pipe(
    everyHookCommand(source),
    Arr.map((text) => Str.replaceAll(PLUGIN_ROOT, root)(text)),
    Arr.map((text) => Str.replace(/^\//u, "")(text)),
  );
};

const hasExtension = (name: string): boolean => EXTENSION.test(baseName(name));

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
