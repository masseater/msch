import { problemInFile } from "@r_masseater/repo-kit/problem";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Record as Rec, Schema, String as Str, pipe } from "effect";

import { problemAtIndex } from "#/shared/lib/text-position.ts";

/** @hime5 msch.project-extensions.rule Rule reporting Claude Code extensions kept in a repository instead of a plugin. */
const RULE: RuleName = "project-claude-extensions";

/** @hime5 msch.project-extensions.settings-file Project settings file of Claude Code, where hooks would be configured. */
const SETTINGS_FILE = ".claude/settings.json";

/** @hime5 msch.project-extensions.setup-event Hook event a repository may still run itself, to set up its environment when a session starts. */
const SETUP_EVENT = "SessionStart";

/** @hime5 msch.project-extensions.extension-directories Folders of project skills, agents, commands, rules and output styles that belong in a plugin instead. */
const EXTENSION_DIRECTORIES = [
  ".claude/skills/",
  ".claude/agents/",
  ".claude/commands/",
  ".claude/rules/",
  ".claude/output-styles/",
];

/** @hime5 msch.project-extensions.reason Explanation added to each finding of why extensions belong in a plugin. */
const REASON =
  "A Claude Code hook, skill, agent, command, rule or output style kept in one repository is copied into the next repository that needs it, and the copies drift apart. Put it in a plugin, enable the plugin in .claude/settings.json, and keep only the settings and the SessionStart environment setup in the repository.";

const Settings = Schema.Struct({
  hooks: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)),
});

const decodeSettings = Schema.decodeUnknownOption(Schema.fromJsonString(Settings));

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
