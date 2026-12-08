import { problemInFile } from "@r_masseater/repo-kit/problem";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Record as Rec, Schema, String as Str, pipe } from "effect";

import { problemAtIndex } from "#/shared/lib/text-position.ts";

/**
 * Rule reporting Claude Code extensions kept in a repository instead of a plugin.
 * @hime5 msch.project-extensions.rule
 */
const RULE: RuleName = "project-claude-extensions";

/**
 * Project settings file of Claude Code, where hooks would be configured.
 * @hime5 msch.project-extensions.settings-file
 */
const SETTINGS_FILE = ".claude/settings.json";

/**
 * Hook event a repository may still run itself, to set up its environment when a session starts.
 * @hime5 msch.project-extensions.setup-event
 */
const SETUP_EVENT = "SessionStart";

/**
 * Folders of project skills, agents, commands, rules and output styles that belong in a plugin
 * instead.
 * @hime5 msch.project-extensions.extension-directories
 */
const EXTENSION_DIRECTORIES = [
  ".claude/skills/",
  ".claude/agents/",
  ".claude/commands/",
  ".claude/rules/",
  ".claude/output-styles/",
];

/**
 * Explanation added to each finding of why extensions belong in a plugin.
 * @hime5 msch.project-extensions.reason
 */
const REASON =
  "A Claude Code hook, skill, agent, command, rule or output style kept in one repository is copied into the next repository that needs it, and the copies drift apart. Put it in a plugin, enable the plugin in .claude/settings.json, and keep only the settings and the SessionStart environment setup in the repository.";

/** Part of the Claude Code settings read here, the hooks by event. */
const Settings = Schema.Struct({
  hooks: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)),
});

/** Parses the settings file text, giving nothing when it is not valid. */
const decodeSettings = Schema.decodeUnknownOption(Schema.fromJsonString(Settings));

/** Reports each hook event other than session setup that the project settings run. */
const hookProblems = (file: string, source: string): readonly Problem[] =>
  pipe(
    decodeSettings(source),
    Option.flatMap(({ hooks }) => Option.fromUndefinedOr(hooks)),
    Option.map(Rec.keys),
    Option.getOrElse((): readonly string[] => []),
    Arr.filter((event) => event !== SETUP_EVENT),
    Arr.map((event) => {
      const message = `runs a ${event} hook from the project settings. ${REASON}`;
      return pipe(
        source,
        Str.indexOf(`"${event}"`),
        Option.match({
          onNone: () => problemInFile(RULE)(file, message),
          onSome: (index) => problemAtIndex(RULE)(file, source)(index, message),
        }),
      );
    }),
  );

/** Reports project hooks and tracked extension files that should move into a plugin. */
export const checkProjectExtensions = Effect.fn("checkProjectExtensions")(
  function* checkProjectExtensions(root: string) {
    const files = yield* RepositoryFiles;
    const settingsFile = files.join(root, SETTINGS_FILE);
    const settings = yield* files.readFile(settingsFile);
    const tracked = yield* files.trackedFiles(root, EXTENSION_DIRECTORIES);
    const extensionProblems = pipe(
      tracked,
      Arr.filter((name) =>
        pipe(
          EXTENSION_DIRECTORIES,
          Arr.some((directory) => Str.startsWith(directory)(name)),
        ),
      ),
      Arr.map((name) =>
        problemInFile(RULE)(
          files.join(root, name),
          `is a Claude Code extension in .claude. ${REASON}`,
        ),
      ),
    );
    return [
      ...Option.match(settings, {
        onNone: (): readonly Problem[] => [],
        onSome: (source) => hookProblems(settingsFile, source),
      }),
      ...extensionProblems,
    ];
  },
);
