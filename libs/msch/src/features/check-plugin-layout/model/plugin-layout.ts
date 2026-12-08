import { problemInFile } from "@r_masseater/repo-kit/problem";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Record as Rec, Schema, String as Str, pipe } from "effect";

import { splitFrontmatter } from "#/shared/lib/frontmatter.ts";
import { pluginsIn } from "#/shared/workspace/index.ts";
import type { Plugin } from "#/shared/workspace/index.ts";

/** @hime5 msch.plugin-layout.rule Rule that checks Claude Code plugins against what claude.ai sync and the plugin loader accept. */
const RULE: RuleName = "plugin-layout";

/** @hime5 msch.plugin-layout.plugin-file Path of the single manifest inside a plugin directory. */
const PLUGIN_FILE = ".claude-plugin/plugin.json";

/** @hime5 msch.plugin-layout.marketplace-file Path whose presence marks a directory as a plugin marketplace. */
const MARKETPLACE_FILE = ".claude-plugin/marketplace.json";

/** @hime5 msch.plugin-layout.skill-file File that defines one skill within a plugin. */
const SKILL_FILE = "SKILL.md";

/** @hime5 msch.plugin-layout.bin-prefix Top-level directory that claude.ai sync refuses inside a plugin. */
const BIN_PREFIX = "bin/";

/** @hime5 msch.plugin-layout.separator Character splitting plugin-relative paths into parts. */
const SEPARATOR = "/";

/** @hime5 msch.plugin-layout.most-files Largest file count claude.ai sync accepts in one plugin. */
const MOST_FILES = 5000;

/** @hime5 msch.plugin-layout.longest-path Longest relative path, in characters, that claude.ai sync accepts. */
const LONGEST_PATH = 472;

/** @hime5 msch.plugin-layout.most-depth Deepest directory nesting that claude.ai sync accepts. */
const MOST_DEPTH = 12;

/** @hime5 msch.plugin-layout.longest-part Longest single path segment that claude.ai sync accepts. */
const LONGEST_PART = 255;

/** @hime5 msch.plugin-layout.longest-description Longest manifest description Claude Code accepts for a plugin. */
const LONGEST_DESCRIPTION = 500;

/** @hime5 msch.plugin-layout.concurrency How many plugins and skill files are inspected at once. */
const CONCURRENCY = 16;

/** @hime5 msch.plugin-layout.plugin-name Valid plugin identifier: one to 64 lowercase letters, digits or hyphens. */
const PLUGIN_NAME = /^[\p{Ll}\p{Nd}-]{1,64}$/u;

/** @hime5 msch.plugin-layout.allowed-path Characters claude.ai sync permits in file paths. */
const ALLOWED_PATH = /^[A-Za-z0-9 _.\-/(),]+$/u;

/** @hime5 msch.plugin-layout.xml-tag Markup that claude.ai rejects in a skill's name or description. */
const XML_TAG = /<[A-Za-z][^>]*>/u;

/** @hime5 msch.plugin-layout.archive Extension of archive files that claude.ai sync refuses. */
const ARCHIVE = ".zip";

/** @hime5 msch.plugin-layout.single Count above which a skill name is shared by several SKILL.md files. */
const SINGLE = 1;

const SkillFields = Schema.Struct({
  name: Schema.optionalKey(Schema.String),
  description: Schema.optionalKey(Schema.String),
});

const decodeSkillFields = Schema.decodeUnknownOption(SkillFields);

const problem = problemInFile(RULE);

interface Violation {
  readonly path: string;
  readonly message: string;
}

const violation = (path: string, message: string): Violation => ({ path, message });

const when = (path: string, message: string, broken: boolean): Option.Option<Violation> =>
  Option.liftPredicate(violation(path, message), () => broken);

/** @hime5 msch.plugin-layout.versioned-message Message for an unpublished plugin whose manifest pins a version, which keeps commits from reaching installed copies. */
const VERSIONED = "sets version. Leave it out so that every commit reaches installed copies.";

/** @hime5 msch.plugin-layout.unversioned-message Message for a plugin published on npm whose manifest omits the version. */
const UNVERSIONED =
  "sets no version. A plugin installed from npm has the version unknown without it, so set the version of the package.";

/** @hime5 msch.plugin-layout.stale-version-message Message for a manifest version that differs from package.json, which leaves installed copies outdated. */
const STALE_VERSION =
  "sets a version other than the one in package.json. Claude Code keeps installed copies on the manifest's version, so set the version of the package.";

/** @hime5 msch.plugin-layout.wordy-message Message for a manifest description past the accepted length. */
const WORDY = `has a description longer than ${String(LONGEST_DESCRIPTION)} characters.`;

const manifestViolations = (plugin: Plugin): readonly Violation[] => {
  const wordy = Option.exists(plugin.description, (text) => text.length > LONGEST_DESCRIPTION);
  const named = `names the plugin ${plugin.name}, which is not 1 to 64 lowercase letters, digits or hyphens.`;
  return pipe(
    [
      when(PLUGIN_FILE, VERSIONED, plugin.versioned && !plugin.published),
      when(PLUGIN_FILE, UNVERSIONED, plugin.published && !plugin.versioned),
      when(
        PLUGIN_FILE,
        STALE_VERSION,
        plugin.published && plugin.versioned && !plugin.matchesPackageVersion,
      ),
      when(PLUGIN_FILE, named, !PLUGIN_NAME.test(plugin.name)),
      when(PLUGIN_FILE, WORDY, wordy),
    ],
    Arr.getSomes,
  );
};

const nestedManifests = (plugin: Plugin): readonly Violation[] =>
  pipe(
    plugin.files,
    Arr.filter((file) => Str.endsWith(PLUGIN_FILE)(file) && file !== PLUGIN_FILE),
    Arr.map((file) =>
      violation(file, `is a second manifest. A plugin has exactly one, at ${PLUGIN_FILE}.`),
    ),
  );

const binViolations = (plugin: Plugin): readonly Violation[] =>
  pipe(
    plugin.files,
    Arr.filter(Str.startsWith(BIN_PREFIX)),
    Arr.map((file) => violation(file, "is under a top-level bin/, which claude.ai sync rejects.")),
  );

/** @hime5 msch.plugin-layout.long-path-message Message for a file path past the length claude.ai sync accepts. */
const LONG_PATH = `has a path longer than ${String(LONGEST_PATH)} characters.`;

/** @hime5 msch.plugin-layout.deep-path-message Message for a file nested deeper than claude.ai sync accepts. */
const DEEP_PATH = `is nested deeper than ${String(MOST_DEPTH)} directories.`;

/** @hime5 msch.plugin-layout.wide-part-message Message for a path segment past the length claude.ai sync accepts. */
const WIDE_PART = `has a path part longer than ${String(LONGEST_PART)} characters.`;

/** @hime5 msch.plugin-layout.bad-characters-message Message for a path with characters claude.ai sync refuses. */
const BAD_CHARACTERS = "has characters outside letters, digits, space and _ . - / ( ).";

/** @hime5 msch.plugin-layout.archive-message Message for an archive file inside a plugin. */
const ARCHIVE_MESSAGE = "is an archive, which claude.ai sync rejects.";

const pathViolation = (file: string): Option.Option<string> => {
  const parts = Str.split(SEPARATOR)(file);
  const wide = pipe(
    parts,
    Arr.some((part) => part.length > LONGEST_PART),
  );
  return pipe(
    [
      [BAD_CHARACTERS, !ALLOWED_PATH.test(file)],
      [LONG_PATH, file.length > LONGEST_PATH],
      [DEEP_PATH, parts.length > MOST_DEPTH],
      [WIDE_PART, wide],
      [ARCHIVE_MESSAGE, Str.endsWith(ARCHIVE)(file)],
    ] as const,
    Arr.findFirst(([, broken]) => broken),
    Option.map(([message]) => message),
  );
};

const pathViolations = (plugin: Plugin): readonly Violation[] =>
  pipe(
    plugin.files,
    Arr.flatMap((file) =>
      pipe(
        pathViolation(file),
        Option.map((message) => violation(file, message)),
        Option.toArray,
      ),
    ),
  );

/** @hime5 msch.plugin-layout.too-many-message Message for a plugin with more files than claude.ai sync accepts. */
const TOO_MANY = `holds more than ${String(MOST_FILES)} files, which claude.ai sync rejects.`;

const countViolations = (plugin: Plugin): readonly Violation[] =>
  pipe(when(PLUGIN_FILE, TOO_MANY, plugin.files.length > MOST_FILES), Option.toArray);

const linkViolations = (
  plugin: Plugin,
  links: ReadonlySet<string>,
  prefix: string,
): readonly Violation[] =>
  pipe(
    plugin.files,
    Arr.filter((file) => links.has(`${prefix}${file}`)),
    Arr.map((file) => violation(file, "is a symbolic link, which claude.ai sync rejects.")),
  );

interface SkillText {
  readonly file: string;
  readonly name: string;
  readonly description: string;
}

const skillTextOf = Effect.fn("skillTextOf")(function* skillTextOf(plugin: Plugin, file: string) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(files.join(plugin.directory, file));
  return pipe(
    text,
    Option.flatMap(splitFrontmatter),
    Option.flatMap(({ fields }) => decodeSkillFields(fields)),
    Option.map((fields): SkillText => ({
      file,
      name: fields.name ?? "",
      description: fields.description ?? "",
    })),
  );
});

const skillViolations = (skills: readonly SkillText[]): readonly Violation[] => {
  const counts = Arr.groupBy(skills, ({ name }) => name);
  return pipe(
    skills,
    Arr.flatMap(({ file, name, description }) =>
      pipe(
        [
          Option.liftPredicate("has no name.", () => Str.isEmpty(name)),
          Option.liftPredicate("has no description.", () => Str.isEmpty(description)),
          Option.liftPredicate("has an XML tag in its name or description.", () =>
            XML_TAG.test(`${name}\n${description}`),
          ),
          Option.liftPredicate(`shares the name ${name} with another SKILL.md of the plugin.`, () =>
            pipe(
              Rec.get(counts, name),
              Option.exists((group) => group.length > SINGLE),
            ),
          ),
        ],
        Arr.getSomes,
        Arr.map((message) => violation(file, message)),
      ),
    ),
  );
};

const skillFilesOf = (plugin: Plugin): readonly string[] =>
  pipe(
    plugin.files,
    Arr.filter((file) => file === SKILL_FILE || Str.endsWith(`${SEPARATOR}${SKILL_FILE}`)(file)),
  );

const violationsOf = Effect.fn("violationsOf")(function* violationsOf(
  root: string,
  plugin: Plugin,
  links: ReadonlySet<string>,
) {
  const files = yield* RepositoryFiles;
  const prefix = `${files.relative(root, plugin.directory)}${SEPARATOR}`;
  const skills = yield* Effect.forEach(skillFilesOf(plugin), (file) => skillTextOf(plugin, file), {
    concurrency: CONCURRENCY,
  });
  return [
    ...manifestViolations(plugin),
    ...nestedManifests(plugin),
    ...binViolations(plugin),
    ...countViolations(plugin),
    ...pathViolations(plugin),
    ...linkViolations(plugin, links, prefix),
    ...skillViolations(Arr.getSomes(skills)),
  ];
});

const rootProblems = Effect.fn("rootProblems")(function* rootProblems(root: string) {
  const files = yield* RepositoryFiles;
  const marketplace = yield* files.exists(files.join(root, MARKETPLACE_FILE));
  const manifest = files.join(root, PLUGIN_FILE);
  const isPlugin = yield* files.exists(manifest);
  return pipe(
    Option.liftPredicate(
      problem(
        manifest,
        "makes the marketplace root a plugin. The marketplace is not itself a plugin.",
      ),
      () => marketplace && isPlugin,
    ),
    Option.toArray,
  );
});

/** @internal */
export const checkPluginLayout = Effect.fn("checkPluginLayout")(function* checkPluginLayout(
  root: string,
) {
  const files = yield* RepositoryFiles;
  const plugins = yield* pluginsIn(root);
  const linked = yield* files.linkedFiles(root);
  const links = new Set(linked);
  const found = yield* Effect.forEach(
    plugins,
    (plugin) =>
      violationsOf(root, plugin, links).pipe(
        Effect.map(
          Arr.map(({ path, message }): Problem =>
            problem(files.join(plugin.directory, path), message),
          ),
        ),
      ),
    { concurrency: CONCURRENCY },
  );
  const marketplace = yield* rootProblems(root);
  return [...Arr.flatten(found), ...marketplace];
});
