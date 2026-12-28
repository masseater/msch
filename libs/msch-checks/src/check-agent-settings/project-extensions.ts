import { problemAtIndex } from "@r_masseater/msch-workspace/text-position";
import { problemInFile } from "@r_masseater/repo-kit/problem";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Record as Rec, Schema, String as Str, pipe } from "effect";

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.project-extensions.rule */
const RULE: RuleName = "project-claude-extensions";

/** @hime5 msch.project-extensions.settings-file */
const SETTINGS_FILE = ".claude/settings.json";

/** @hime5 msch.project-extensions.extension-directories */
const EXTENSION_DIRECTORIES = [
  ".claude/skills/",
  ".claude/agents/",
  ".claude/commands/",
  ".claude/rules/",
  ".claude/output-styles/",
];

/** @hime5 msch.project-extensions.reason */
const REASON =
  "A Claude Code hook, skill, agent, command, rule or output style kept in one repository is copied into the next repository that needs it, and the copies drift apart. Put it in a plugin, enable the plugin in .claude/settings.json, and keep only the settings in the repository. The cloud environment's setup script and vp install set up a session.";

/** @hime5 msch.project-extensions.settings */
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

export const checkProjectExtensions = Effect.fn(function* checkProjectExtensions(root: string) {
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
});
