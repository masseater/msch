import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Order, Schema, String as Str, pipe } from "effect";

import { splitFrontmatter } from "#/shared/lib/frontmatter.ts";
import type { Frontmatter } from "#/shared/lib/frontmatter.ts";

import { workspaceProjects } from "./workspace-projects.ts";

/**
 * Manifest that makes a workspace a Claude Code plugin.
 * @hime5 msch.plugins.plugin-file
 */
const PLUGIN_FILE = ".claude-plugin/plugin.json";

/**
 * Directory of a plugin that holds its skills.
 * @hime5 msch.plugins.skills-directory
 */
const SKILLS_DIRECTORY = "skills";

/**
 * File that defines a skill inside its directory.
 * @hime5 msch.plugins.skill-file
 */
const SKILL_FILE = "SKILL.md";

/**
 * How many skills are read at once.
 * @hime5 msch.plugins.concurrency
 */
const CONCURRENCY = 16;

/**
 * Separates the parts of a repository path.
 * @hime5 msch.plugins.separator
 */
const SEPARATOR = "/";

/** Shape of a plugin manifest, read for its name, description and version. */
const PluginManifest = Schema.fromJsonString(
  Schema.Struct({
    name: Schema.String,
    description: Schema.optionalKey(Schema.String),
    version: Schema.optionalKey(Schema.Unknown),
  }),
);

/** Reads a plugin manifest. */
const decodeManifest = Schema.decodeUnknownOption(PluginManifest);

/**
 * Package manifest whose version a plugin's version must match.
 * @hime5 msch.plugins.package-file
 */
const PACKAGE_FILE = "package.json";

/** Shape of a package manifest, read only for its version. */
const PackageVersion = Schema.fromJsonString(
  Schema.Struct({ version: Schema.optionalKey(Schema.String) }),
);

/** Reads the version of a package manifest. */
const decodePackageVersion = Schema.decodeUnknownOption(PackageVersion);

/** One skill of a plugin with its text and frontmatter, as the skill checks read it. */
export interface PluginSkill {
  readonly plugin: string;
  readonly name: string;
  readonly directory: string;
  readonly file: string;
  readonly source: string;
  readonly frontmatter: Frontmatter;
  readonly files: readonly string[];
}

/** A Claude Code plugin in a workspace, with its skills and how it is versioned and published. */
export interface Plugin {
  readonly name: string;
  readonly directory: string;
  readonly description: Option.Option<string>;
  readonly versioned: boolean;
  readonly published: boolean;
  readonly matchesPackageVersion: boolean;
  readonly files: readonly string[];
  readonly skills: readonly PluginSkill[];
}

/** The repository root and its tracked files, shared by every plugin read in one run. */
interface Scan {
  readonly root: string;
  readonly listed: readonly string[];
}

/** Orders skills by name, so output is stable. */
const bySkillName = Order.mapInput(Str.Order, ({ name }: PluginSkill) => name);

/** Reads one skill of a plugin, if its directory holds a skill file. */
const skillIn = Effect.fn("skillIn")(function* skillIn(
  scan: Scan,
  { plugin, skills }: { readonly plugin: string; readonly skills: string },
  name: string,
) {
  const files = yield* RepositoryFiles;
  const directory = files.join(skills, name);
  const file = files.join(directory, SKILL_FILE);
  const source = yield* files.readFile(file);
  const prefix = `${files.relative(scan.root, directory)}${SEPARATOR}`;
  const inside = pipe(
    scan.listed,
    Arr.filter(Str.startsWith(prefix)),
    Arr.map((entry) => files.join(scan.root, entry)),
  );
  return pipe(
    source,
    Option.flatMap((text) =>
      pipe(
        splitFrontmatter(text),
        Option.map((frontmatter): PluginSkill => ({
          plugin,
          name,
          directory,
          file,
          source: text,
          frontmatter,
          files: inside,
        })),
      ),
    ),
  );
});

/** Lists the tracked files under a directory, relative to it. */
const filesUnder = Effect.fn("filesUnder")(function* filesUnder(scan: Scan, directory: string) {
  const files = yield* RepositoryFiles;
  const prefix = `${files.relative(scan.root, directory)}${SEPARATOR}`;
  return pipe(scan.listed, Arr.filter(Str.startsWith(prefix)), Arr.map(Str.slice(prefix.length)));
});

/** Reads every skill of a plugin. */
const skillsOf = Effect.fn("skillsOf")(function* skillsOf(
  scan: Scan,
  plugin: string,
  directory: string,
) {
  const files = yield* RepositoryFiles;
  const skills = files.join(directory, SKILLS_DIRECTORY);
  const names = yield* files.readDirectory(skills);
  const found = yield* Effect.forEach(names, (entry) => skillIn(scan, { plugin, skills }, entry), {
    concurrency: CONCURRENCY,
  });
  return Arr.sort(Arr.getSomes(found), bySkillName);
});

/** Reads the package version of a plugin's workspace. */
const packageVersionAt = Effect.fn("packageVersionAt")(function* packageVersionAt(
  directory: string,
) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(files.join(directory, PACKAGE_FILE));
  return pipe(
    text,
    Option.flatMap(decodePackageVersion),
    Option.flatMapNullishOr(({ version }) => version),
  );
});

/** A workspace that may hold a plugin, with whether it is published. */
interface Workspace {
  readonly directory: string;
  readonly published: boolean;
}

/** Reads the plugin a workspace holds, if any. */
const pluginAt = Effect.fn("pluginAt")(function* pluginAt(
  scan: Scan,
  { directory, published }: Workspace,
) {
  const files = yield* RepositoryFiles;
  const manifest = yield* files.readFile(files.join(directory, PLUGIN_FILE));
  const decoded = pipe(manifest, Option.flatMap(decodeManifest));
  if (Option.isNone(decoded)) {
    return Option.none<Plugin>();
  }
  const { name } = decoded.value;
  const packageVersion = yield* packageVersionAt(directory);
  const inside = yield* filesUnder(scan, directory);
  const skills = yield* skillsOf(scan, name, directory);
  return Option.some<Plugin>({
    name,
    directory,
    description: Option.fromUndefinedOr(decoded.value.description),
    versioned: "version" in decoded.value,
    published,
    matchesPackageVersion: Option.contains(packageVersion, decoded.value.version),
    files: inside,
    skills,
  });
});

/**
 * Reads every Claude Code plugin of the repository with its skills.
 * @internal
 */
export const pluginsIn = Effect.fn("pluginsIn")(function* pluginsIn(root: string) {
  const files = yield* RepositoryFiles;
  const projects = yield* workspaceProjects(root);
  const listed = yield* files.listedFiles(root);
  const found = yield* Effect.forEach(
    projects,
    ({ directory, published }) =>
      pluginAt({ root, listed }, { directory: files.join(root, directory), published }),
    { concurrency: CONCURRENCY },
  );
  return Arr.getSomes(found);
});

/**
 * A skill name with a hyphen is distinctive enough to be recognized without backticks.
 * @hime5 msch.plugins.hyphenated
 */
const HYPHENATED = "-";

/**
 * Quotes a one-word skill name, which would otherwise match ordinary words.
 * @hime5 msch.plugins.backtick
 */
const BACKTICK = "`";

/**
 * Builds the pattern that finds a skill being named in text without matching paths or other words.
 */
const namePattern = (skill: string): string =>
  pipe(
    Option.liftPredicate(skill, Str.includes(HYPHENATED)),
    Option.match({
      onNone: () => String.raw`${BACKTICK}${skill}${BACKTICK}(?!\]\()`,
      onSome: () => String.raw`(?<![\w/.@#-])${skill}(?![\w/#-]|\.[a-z])`,
    }),
  );

/**
 * Tells whether a text names a skill.
 * @internal
 */
export const namesSkill =
  (skill: string) =>
  (text: string): boolean =>
    new RegExp(namePattern(skill), "u").test(text);

/**
 * Opens the generated list of skills in a document.
 * @hime5 msch.plugins.skills-start
 */
export const SKILLS_START = "<!-- skills:generated -->";

/**
 * Closes the generated list of skills in a document.
 * @hime5 msch.plugins.skills-end
 */
export const SKILLS_END = "<!-- /skills:generated -->";
