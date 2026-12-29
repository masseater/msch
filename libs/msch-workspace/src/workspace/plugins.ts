import { SKILL_FILE } from "@r_masseater/glossary";
import { PLUGIN_FILE } from "@r_masseater/msch-vocabulary";
import { readManifest } from "@r_masseater/repo-kit/package-dependencies";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import {
  Array as Arr,
  Effect,
  Option,
  Order,
  Predicate,
  Record as Rec,
  Schema,
  String as Str,
  pipe,
} from "effect";

import { splitFrontmatter } from "#/frontmatter/index.ts";
import type { problemsInFiles } from "#/scanned-files/index.ts";

import { workspaceProjects } from "./workspace-projects.ts";

type Frontmatter = Option.Option.Value<ReturnType<typeof splitFrontmatter>>;

/** @hime5 msch.plugins.skills-directory */
const SKILLS_DIRECTORY = "skills";

/** @hime5 msch.plugins.concurrency */
const CONCURRENCY = 16;

/** @hime5 msch.plugins.separator */
const SEPARATOR = "/";

/** @hime5 msch.plugins.plugin-manifest */
const PluginManifest = Schema.fromJsonString(
  Schema.Struct({
    name: Schema.String,
    description: Schema.optionalKey(Schema.String),
    version: Schema.optionalKey(Schema.Unknown),
  }),
);

const decodeManifest = Schema.decodeUnknownOption(PluginManifest);

const decodeFields = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown)),
);

/** @hime5 msch.plugins.plugin-skill */
export type PluginSkill = Pick<
  Parameters<Parameters<typeof problemsInFiles>[2]>[0],
  "file" | "source"
> & {
  readonly plugin: string;
  readonly name: string;
  readonly directory: string;
  readonly frontmatter: Frontmatter;
  readonly files: readonly string[];
};

/** @hime5 msch.plugins.versioning */
export type PluginVersioning =
  | { readonly kind: "unversioned" }
  | { readonly kind: "matches-package" }
  | { readonly kind: "stale" };

/** @hime5 msch.plugins.plugin */
export interface Plugin {
  readonly name: string;
  readonly directory: string;
  readonly description: Option.Option<string>;
  readonly published: boolean;
  readonly versioning: PluginVersioning;
  readonly manifestFields: readonly string[];
  readonly files: readonly string[];
  readonly skills: readonly PluginSkill[];
}

/** @hime5 msch.plugins.scan */
interface Scan {
  readonly root: string;
  readonly listed: readonly string[];
}

const bySkillName = Order.mapInput(Str.Order, ({ name }: PluginSkill) => name);

const skillIn = Effect.fn(function* skillIn(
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

const filesUnder = Effect.fn(function* filesUnder(scan: Scan, directory: string) {
  const files = yield* RepositoryFiles;
  const prefix = `${files.relative(scan.root, directory)}${SEPARATOR}`;
  return pipe(scan.listed, Arr.filter(Str.startsWith(prefix)), Arr.map(Str.slice(prefix.length)));
});

const skillsOf = Effect.fn(function* skillsOf(scan: Scan, plugin: string, directory: string) {
  const files = yield* RepositoryFiles;
  const skills = files.join(directory, SKILLS_DIRECTORY);
  const names = yield* files.readDirectory(skills);
  const found = yield* Effect.forEach(names, (entry) => skillIn(scan, { plugin, skills }, entry), {
    concurrency: CONCURRENCY,
  });
  return Arr.sort(Arr.getSomes(found), bySkillName);
});

const packageVersionAt = Effect.fn(function* packageVersionAt(directory: string) {
  const manifest = yield* readManifest(directory);
  return pipe(
    manifest,
    Option.flatMapNullishOr(({ version }) => version),
  );
});

/** @hime5 msch.plugins.workspace */
interface Workspace {
  readonly directory: string;
  readonly published: boolean;
}

const versioningOf = (
  hasVersion: boolean,
  version: string | undefined,
  packageVersion: Option.Option<string>,
): PluginVersioning => {
  if (!hasVersion) {
    return { kind: "unversioned" };
  }
  if (Option.contains(packageVersion, version)) {
    return { kind: "matches-package" };
  }
  return { kind: "stale" };
};

const stringOrUndefined = (value: unknown): string | undefined =>
  pipe(Option.liftPredicate(value, Predicate.isString), Option.getOrUndefined);

const pluginAt = Effect.fn(function* pluginAt(scan: Scan, { directory, published }: Workspace) {
  const files = yield* RepositoryFiles;
  const manifest = yield* files.readFile(files.join(directory, PLUGIN_FILE));
  const decoded = pipe(manifest, Option.flatMap(decodeManifest));
  if (Option.isNone(decoded)) {
    return Option.none<Plugin>();
  }
  const { name, description, version } = decoded.value;
  const packageVersion = yield* packageVersionAt(directory);
  const inside = yield* filesUnder(scan, directory);
  const skills = yield* skillsOf(scan, name, directory);
  return Option.some<Plugin>({
    name,
    directory,
    description: Option.fromUndefinedOr(description),
    published,
    versioning: versioningOf(
      "version" in decoded.value,
      stringOrUndefined(version),
      packageVersion,
    ),
    manifestFields: pipe(
      manifest,
      Option.flatMap(decodeFields),
      Option.match({ onNone: () => [], onSome: Rec.keys }),
    ),
    files: inside,
    skills,
  });
});

/** @internal */
export const pluginsIn = Effect.fn(function* pluginsIn(root: string) {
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

/** @hime5 msch.plugins.hyphenated */
const HYPHENATED = "-";

/** @hime5 msch.plugins.backtick */
const BACKTICK = "`";

const namePattern = (skill: string): string =>
  pipe(
    Option.liftPredicate(skill, Str.includes(HYPHENATED)),
    Option.match({
      onNone: () => String.raw`${BACKTICK}${skill}${BACKTICK}(?!\]\()`,
      onSome: () => String.raw`(?<![\w/.@#-])${skill}(?![\w/#-]|\.[a-z])`,
    }),
  );

/** @internal */
export const namesSkill =
  (skill: string) =>
  (text: string): boolean =>
    new RegExp(namePattern(skill), "u").test(text);
