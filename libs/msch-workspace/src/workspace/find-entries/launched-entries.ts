import { launchedScripts } from "@r_masseater/agent-effect-plugins";
import { scriptMentions } from "@r_masseater/agent-md-rules/skill-scripts";
import { SCRIPT_EXTENSION, SKILL_FILE } from "@r_masseater/glossary";
import { PLUGIN_FILE } from "@r_masseater/msch-vocabulary";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Order, Schema, String as Str, pipe } from "effect";

import { workspaceDirectories } from "#/workspace/workspace-projects.ts";

import { taskEntries } from "./task-entries.ts";

/** @hime5 msch.launched-entries.root */
const ROOT = ".";

/** @hime5 msch.launched-entries.hooks-file */
const HOOKS_FILE = "hooks/hooks.json";

/** @hime5 msch.launched-entries.skill-directory */
const SKILL_DIRECTORY = `\${CLAUDE_SKILL_DIR}/`;

/** @hime5 msch.launched-entries.read-concurrency */
const READ_CONCURRENCY = 16;

/** @hime5 msch.launched-entries.json */
const JsonText = Schema.fromJsonString(Schema.Unknown);

const decodeJson = Schema.decodeUnknownOption(JsonText);

const isInside = (file: string, name: string): boolean =>
  file === name || Str.endsWith(`/${name}`)(file);

const readJson = Effect.fn(function* readJson(file: string) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(file);
  return pipe(text, Option.flatMap(decodeJson), Option.getOrUndefined);
});

const pluginEntries = Effect.fn(function* pluginEntries(root: string, manifest: string) {
  const files = yield* RepositoryFiles;
  const plugin = files.dirname(files.dirname(manifest));
  const hooks = yield* readJson(files.join(root, plugin, HOOKS_FILE));
  const declared = yield* readJson(files.join(root, manifest));
  return pipe(
    launchedScripts(hooks, declared),
    Arr.map((script) => files.join(plugin, script)),
  );
});

const skillPathOf = (text: string): Option.Option<string> =>
  pipe(
    Option.some(text),
    Option.filter(Str.startsWith(SKILL_DIRECTORY)),
    Option.map((word) => Str.slice(SKILL_DIRECTORY.length)(word)),
  );

const skillEntries = Effect.fn(function* skillEntries(root: string, skill: string) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(files.join(root, skill));
  const directory = files.dirname(skill);
  return pipe(
    Option.toArray(text),
    Arr.flatMap(scriptMentions),
    Arr.flatMap((mention) => {
      if (mention.kind === "link") {
        return [mention.text];
      }
      return Option.toArray(skillPathOf(mention.text));
    }),
    Arr.filter(Str.endsWith(SCRIPT_EXTENSION.ts)),
    Arr.map((path) => files.join(directory, path)),
    Arr.filter(Str.startsWith(`${directory}/`)),
  );
});

/** @internal */
export const launchedEntries = Effect.fn(function* launchedEntries(root: string) {
  const files = yield* RepositoryFiles;
  const listed = yield* files.listedFiles(root);
  const fromPlugins = yield* Effect.forEach(
    pipe(
      listed,
      Arr.filter((file) => isInside(file, PLUGIN_FILE)),
    ),
    (manifest) => pluginEntries(root, manifest),
    { concurrency: READ_CONCURRENCY },
  );
  const fromSkills = yield* Effect.forEach(
    pipe(
      listed,
      Arr.filter((file) => isInside(file, SKILL_FILE)),
    ),
    (skill) => skillEntries(root, skill),
    { concurrency: READ_CONCURRENCY },
  );
  const directories = yield* workspaceDirectories(root);
  const fromTasks = yield* Effect.forEach(
    Arr.dedupe([ROOT, ...directories]),
    (directory) => taskEntries(root, directory),
    { concurrency: READ_CONCURRENCY },
  );
  return pipe(
    Arr.flatten([...fromPlugins, ...fromSkills, ...fromTasks]),
    Arr.filter((file) => Arr.contains(listed, file)),
    Arr.dedupe,
    (found) => Arr.sort(found, Order.String),
  );
});
