import { SKILL_FILE } from "@r_masseater/glossary";
import { PLUGIN_FILE } from "@r_masseater/msch-vocabulary";
import type { pluginsIn } from "@r_masseater/msch-workspace/workspace";
import { Array as Arr, Option, String as Str, pipe } from "effect";
import type { Effect } from "effect";

type Plugin = Pick<
  Effect.Success<ReturnType<typeof pluginsIn>>[number],
  "directory" | "files" | "manifestFields"
>;

/** @hime5 msch.plugins-directory.prefix */
const PREFIX = "plugins/";

/** @hime5 msch.plugins-directory.separator */
const SEPARATOR = "/";

/** @hime5 msch.plugins-directory.alone */
const ALONE = 1;

/** @hime5 msch.plugins-directory.component-files */
const COMPONENT_FILES: ReadonlySet<string> = new Set([
  SKILL_FILE,
  "hooks/hooks.json",
  "monitors/monitors.json",
  ".mcp.json",
  ".lsp.json",
]);

/** @hime5 msch.plugins-directory.component-directories */
const COMPONENT_DIRECTORIES: readonly string[] = [
  "commands/",
  "agents/",
  "output-styles/",
  "workflows/",
  "themes/",
];

/** @hime5 msch.plugins-directory.skills */
const SKILLS = "skills/";

/** @hime5 msch.plugins-directory.component-fields */
const COMPONENT_FIELDS: ReadonlySet<string> = new Set([
  "skills",
  "commands",
  "agents",
  "hooks",
  "mcpServers",
  "lspServers",
  "outputStyles",
  "workflows",
  "channels",
  "types",
  "themes",
  "monitors",
  "experimental",
]);

/** @hime5 msch.plugins-directory.loose */
const LOOSE =
  "is in no plugin. plugins/ holds only agent plugins, one directory each. Move the file into the plugin that uses it or out of plugins/.";

/** @hime5 msch.plugins-directory.no-manifest */
const NO_MANIFEST =
  "is missing, so the directory is no agent plugin. plugins/ holds only agent plugins. Move the directory to where the repository keeps code of its kind, or make it a plugin.";

/** @hime5 msch.plugins-directory.unread */
const UNREAD =
  "is not the manifest of a plugin that msch can check. Give the manifest a name, and the directory a package.json that the pnpm workspace includes.";

/** @hime5 msch.plugins-directory.hollow */
const HOLLOW =
  "belongs to a plugin with nothing to load. An agent plugin has at least one skill, hook, command, agent, server or other component. Add it, or move the directory out of plugins/.";

const isComponent = (file: string): boolean =>
  COMPONENT_FILES.has(file) ||
  (Str.startsWith(SKILLS)(file) && Str.endsWith(`${SEPARATOR}${SKILL_FILE}`)(file)) ||
  pipe(
    COMPONENT_DIRECTORIES,
    Arr.some((directory) => Str.startsWith(directory)(file)),
  );

const loadsNothing = ({ files, manifestFields }: Plugin): boolean =>
  !pipe(files, Arr.some(isComponent)) &&
  !pipe(
    manifestFields,
    Arr.some((field) => COMPONENT_FIELDS.has(field)),
  );

const directoryMessage = (
  listed: ReadonlySet<string>,
  plugin: Option.Option<Plugin>,
  manifest: string,
): Option.Option<string> => {
  if (Option.isSome(plugin)) {
    return Option.liftPredicate(HOLLOW, () => loadsNothing(plugin.value));
  }
  if (listed.has(manifest)) {
    return Option.some(UNREAD);
  }
  return Option.some(NO_MANIFEST);
};

/** @internal */
export const pluginsDirectoryViolations = (
  listed: readonly string[],
  plugins: readonly Plugin[],
): readonly { readonly path: string; readonly message: string }[] => {
  const known = new Set(listed);
  const inside = pipe(listed, Arr.filter(Str.startsWith(PREFIX)));
  const names = pipe(
    inside,
    Arr.map((file) => Str.split(SEPARATOR)(Str.slice(PREFIX.length)(file))),
  );
  const loose = pipe(
    names,
    Arr.filter(({ length }) => length === ALONE),
    Arr.map(([file]) => ({ path: `${PREFIX}${file}`, message: LOOSE })),
  );
  const directories = pipe(
    names,
    Arr.filter(({ length }) => length > ALONE),
    Arr.map(([name]) => `${PREFIX}${name}`),
    Arr.dedupe,
    Arr.flatMap((directory) => {
      const path = `${directory}${SEPARATOR}${PLUGIN_FILE}`;
      const plugin = pipe(
        plugins,
        Arr.findFirst((candidate) => candidate.directory === directory),
      );
      return pipe(
        directoryMessage(known, plugin, path),
        Option.map((message) => ({ path, message })),
        Option.toArray,
      );
    }),
  );
  return [...loose, ...directories];
};
