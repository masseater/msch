import { SKILL_FILE } from "@r_masseater/glossary";
import { PLUGIN_FILE } from "@r_masseater/msch-vocabulary";
import { splitFrontmatter } from "@r_masseater/msch-workspace/frontmatter";
import { pluginsIn } from "@r_masseater/msch-workspace/workspace";
import { problemInFile } from "@r_masseater/repo-kit/problem";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Record as Rec, Schema, String as Str, pipe } from "effect";
import { DomUtils, ElementType, parseDocument } from "htmlparser2";

import { pluginsDirectoryViolations } from "./plugins-directory.ts";

type Plugin = Effect.Success<ReturnType<typeof pluginsIn>>[number];

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.plugin-layout.rule */
const RULE: RuleName = "plugin-layout";

/** @hime5 msch.plugin-layout.marketplace-file */
const MARKETPLACE_FILE = ".claude-plugin/marketplace.json";

/** @hime5 msch.plugin-layout.bin-prefix */
const BIN_PREFIX = "bin/";

/** @hime5 msch.plugin-layout.separator */
const SEPARATOR = "/";

/** @hime5 msch.plugin-layout.most-files */
const MOST_FILES = 5000;

/** @hime5 msch.plugin-layout.longest-path */
const LONGEST_PATH = 472;

/** @hime5 msch.plugin-layout.most-depth */
const MOST_DEPTH = 12;

/** @hime5 msch.plugin-layout.longest-part */
const LONGEST_PART = 255;

/** @hime5 msch.plugin-layout.longest-description */
const LONGEST_DESCRIPTION = 500;

/** @hime5 msch.plugin-layout.concurrency */
const CONCURRENCY = 16;

/** @hime5 msch.plugin-layout.plugin-name */
const PLUGIN_NAME = /^[\p{Ll}\p{Nd}-]{1,64}$/u;

/** @hime5 msch.plugin-layout.allowed-path */
const ALLOWED_PATH = /^[A-Za-z0-9 _.\-/(),]+$/u;

/** @hime5 msch.plugin-layout.archive */
const ARCHIVE = ".zip";

/** @hime5 msch.plugin-layout.single */
const SINGLE = 1;

/** @hime5 msch.plugin-layout.skill-fields */
const SkillFields = Schema.Struct({
  name: Schema.optionalKey(Schema.String),
  description: Schema.optionalKey(Schema.String),
});

const decodeSkillFields = Schema.decodeUnknownOption(SkillFields);

const problem = problemInFile(RULE);

/** @hime5 msch.plugin-layout.violation */
interface Violation {
  readonly path: string;
  readonly message: string;
}

const violation = (path: string, message: string): Violation => ({ path, message });

const when = (path: string, message: string, broken: boolean): Option.Option<Violation> =>
  Option.liftPredicate(violation(path, message), () => broken);

/** @hime5 msch.plugin-layout.versioned-message */
const VERSIONED = "sets version. Leave it out so that every commit reaches installed copies.";

/** @hime5 msch.plugin-layout.unversioned-message */
const UNVERSIONED =
  "sets no version. A plugin installed from npm has the version unknown without it, so set the version of the package.";

/** @hime5 msch.plugin-layout.stale-version-message */
const STALE_VERSION =
  "sets a version other than the one in package.json. Claude Code keeps installed copies on the manifest's version, so set the version of the package.";

/** @hime5 msch.plugin-layout.wordy-message */
const WORDY = `has a description longer than ${String(LONGEST_DESCRIPTION)} characters.`;

const manifestViolations = (plugin: Plugin): readonly Violation[] => {
  const wordy = Option.exists(plugin.description, (text) => text.length > LONGEST_DESCRIPTION);
  const named = `names the plugin ${plugin.name}, which is not 1 to 64 lowercase letters, digits or hyphens.`;
  const versioned = plugin.versioning.kind !== "unversioned";
  return pipe(
    [
      when(PLUGIN_FILE, VERSIONED, versioned && !plugin.published),
      when(PLUGIN_FILE, UNVERSIONED, plugin.published && !versioned),
      when(PLUGIN_FILE, STALE_VERSION, plugin.published && plugin.versioning.kind === "stale"),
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

/** @hime5 msch.plugin-layout.long-path-message */
const LONG_PATH = `has a path longer than ${String(LONGEST_PATH)} characters.`;

/** @hime5 msch.plugin-layout.deep-path-message */
const DEEP_PATH = `is nested deeper than ${String(MOST_DEPTH)} directories.`;

/** @hime5 msch.plugin-layout.wide-part-message */
const WIDE_PART = `has a path part longer than ${String(LONGEST_PART)} characters.`;

/** @hime5 msch.plugin-layout.bad-characters-message */
const BAD_CHARACTERS = "has characters outside letters, digits, space and _ . - / ( ).";

/** @hime5 msch.plugin-layout.archive-message */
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

/** @hime5 msch.plugin-layout.too-many-message */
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

/** @hime5 msch.plugin-layout.skill-text */
interface SkillText {
  readonly file: string;
  readonly name: string;
  readonly description: string;
}

const skillTextOf = Effect.fn(function* skillTextOf(plugin: Plugin, file: string) {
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

const hasXmlTag = (text: string): boolean =>
  Arr.isReadonlyArrayNonEmpty(
    DomUtils.filter(
      (node) =>
        node.type === ElementType.Tag ||
        node.type === ElementType.Script ||
        node.type === ElementType.Style,
      parseDocument(text).children,
      true,
    ),
  );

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
            hasXmlTag(`${name}\n${description}`),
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

const violationsOf = Effect.fn(function* violationsOf(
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

const rootProblems = Effect.fn(function* rootProblems(root: string) {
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
export const checkPluginLayout = Effect.fn(function* checkPluginLayout(root: string) {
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
  const listed = yield* files.listedFiles(root);
  const placed = pipe(
    plugins,
    Arr.map((plugin) => ({ ...plugin, directory: files.relative(root, plugin.directory) })),
  );
  const strays = pipe(
    pluginsDirectoryViolations(listed, placed),
    Arr.map(({ path, message }): Problem => problem(files.join(root, path), message)),
  );
  return [...Arr.flatten(found), ...marketplace, ...strays];
});
