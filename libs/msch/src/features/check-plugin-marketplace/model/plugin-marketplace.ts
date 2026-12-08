import { PACKAGE_JSON_FILE } from "@r_masseater/node-repo/kestrion";
import { problemInFile } from "@r_masseater/repo-kit/problem";
import type { RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Predicate, Schema, String as Str, pipe } from "effect";

import { workspaceProjects } from "#/shared/workspace/index.ts";
import type { WorkspaceProject } from "#/shared/workspace/index.ts";

/**
 * Rule that keeps the plugin marketplace file in step with the plugins of the repository.
 * @hime5 msch.plugin-marketplace.rule
 */
const RULE: RuleName = "plugin-marketplace";

/**
 * Directory where Claude Code looks for plugin and marketplace manifests.
 * @hime5 msch.plugin-marketplace.plugin-directory
 */
const PLUGIN_DIRECTORY = ".claude-plugin";

/**
 * Manifest that makes a workspace a Claude Code plugin.
 * @hime5 msch.plugin-marketplace.plugin-file
 */
const PLUGIN_FILE = `${PLUGIN_DIRECTORY}/plugin.json`;

/**
 * Manifest that lists the repository's plugins so Claude Code can install them.
 * @hime5 msch.plugin-marketplace.marketplace-file
 */
const MARKETPLACE_FILE = `${PLUGIN_DIRECTORY}/marketplace.json`;

/**
 * Indentation of the generated marketplace manifest.
 * @hime5 msch.plugin-marketplace.indent
 */
const INDENT = 2;

/** Shape of the marketplace owner, a name with an optional link. */
const OwnerSchema = Schema.Struct({ name: Schema.String, url: Schema.optionalKey(Schema.String) });

/** Shape of a package author, written as a string or as an object. */
const Person = Schema.Union([Schema.String, OwnerSchema]);

/** Shape of the root manifest fields the marketplace takes its name, description and owner from. */
const RootManifest = Schema.fromJsonString(
  Schema.Struct({
    name: Schema.String,
    description: Schema.optionalKey(Schema.String),
    author: Schema.optionalKey(Person),
  }),
);

/** Shape of a plugin manifest, read only for the plugin name. */
const PluginManifest = Schema.fromJsonString(Schema.Struct({ name: Schema.String }));

/** Shape of a marketplace source that installs a plugin from npm. */
const NpmSource = Schema.Struct({ source: Schema.Literal("npm"), package: Schema.String });

/** Shape of one plugin entry in the marketplace. */
const PluginSchema = Schema.Struct({
  name: Schema.String,
  source: Schema.Union([Schema.String, NpmSource]),
  description: Schema.String,
});

/** Shape of the marketplace description block. */
const MetadataSchema = Schema.Struct({ description: Schema.String });

/** Shape of the marketplace manifest as Claude Code reads it. */
const Marketplace = Schema.fromJsonString(
  Schema.Struct({
    name: Schema.String,
    owner: OwnerSchema,
    metadata: Schema.optionalKey(MetadataSchema),
    plugins: Schema.Array(PluginSchema),
  }),
  { space: INDENT },
);

/** Reads the root manifest fields the marketplace needs. */
const decodeRoot = Schema.decodeUnknownOption(RootManifest);

/** Reads the name of a plugin from its manifest. */
const decodePlugin = Schema.decodeUnknownOption(PluginManifest);

/** Writes the marketplace manifest as JSON. */
const encodeMarketplace = Schema.encodeEffect(Marketplace);

/** One plugin entry in the marketplace. */
type Plugin = typeof PluginSchema.Type;

/** The marketplace owner. */
type Owner = typeof OwnerSchema.Type;

/**
 * Derives a marketplace name from the root package name, in the lowercase hyphenated form Claude
 * Code accepts.
 */
const marketplaceName = (packageName: string): string =>
  pipe(
    Str.toLowerCase(packageName),
    Str.replace(/^@/u, ""),
    Str.replaceAll(/[^a-z0-9]+/gu, "-"),
    Str.replaceAll(/^-+|-+$/gu, ""),
  );

/** Reads a package author as a marketplace owner. */
const ownerOf = (author: typeof Person.Type): Owner => {
  if (Predicate.isString(author)) {
    return { name: author };
  }
  return author;
};

/** Points the marketplace at npm for a published plugin and at its directory otherwise. */
const sourceOf = (project: WorkspaceProject): Plugin["source"] =>
  pipe(
    project.packageName,
    Option.filter(() => project.published),
    Option.match({
      onNone: (): Plugin["source"] => `./${project.directory}`,
      onSome: (name): Plugin["source"] => ({ source: "npm", package: name }),
    }),
  );

/** Reads the marketplace entry of a workspace that is a plugin. */
const pluginIn = Effect.fn("pluginIn")(function* pluginIn(root: string, project: WorkspaceProject) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(files.join(root, project.directory, PLUGIN_FILE));
  return pipe(
    text,
    Option.flatMap(decodePlugin),
    Option.map(({ name }): Plugin => ({
      name,
      source: sourceOf(project),
      description: Option.getOrElse(project.description, () => ""),
    })),
  );
});

/** Builds a marketplace finding about a whole file. */
const problem = problemInFile(RULE);

/** Collects the marketplace entries of every plugin workspace. */
const pluginsIn = Effect.fn("pluginsIn")(function* pluginsIn(root: string) {
  const projects = yield* workspaceProjects(root);
  const found = yield* Effect.forEach(projects, (project) => pluginIn(root, project), {
    concurrency: "unbounded",
  });
  return Arr.getSomes(found);
});

/** Adds the description block to the marketplace when the root package has a description. */
const described = (
  description: string | undefined,
): { readonly metadata?: { readonly description: string } } =>
  pipe(
    Option.fromUndefinedOr(description),
    Option.match({
      onNone: () => ({}),
      onSome: (text) => ({ metadata: { description: text } }),
    }),
  );

/** Reads the marketplace name, description and owner from the root manifest. */
const ownerIn = Effect.fn("ownerIn")(function* ownerIn(root: string) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(files.join(root, PACKAGE_JSON_FILE));
  return pipe(
    text,
    Option.flatMap(decodeRoot),
    Option.flatMap(({ name, description, author }) =>
      pipe(
        Option.fromUndefinedOr(author),
        Option.map((found) => ({
          name: marketplaceName(name),
          owner: ownerOf(found),
          ...described(description),
        })),
      ),
    ),
  );
});

/** Writes the expected marketplace manifest and reports when it was out of date. */
const rewrite = Effect.fn("rewrite")(function* rewrite(file: string, expected: string) {
  const files = yield* RepositoryFiles;
  const written = yield* files.readFile(file);
  if (Option.exists(written, (text) => text === expected)) {
    return [];
  }
  yield* files.writeFile(file, expected);
  return [
    problem(
      file,
      `${MARKETPLACE_FILE} is generated from the workspaces that have ${PLUGIN_FILE}. msch rewrote it; commit the result.`,
    ),
  ];
});

/** Reports a marketplace manifest left behind after the last plugin was removed. */
const withoutPlugins = Effect.fn("withoutPlugins")(function* withoutPlugins(file: string) {
  const files = yield* RepositoryFiles;
  const present = yield* files.exists(file);
  if (!present) {
    return [];
  }
  return [problem(file, `No workspace has ${PLUGIN_FILE}. Delete ${MARKETPLACE_FILE}.`)];
});

/**
 * Writes the marketplace manifest from the plugins of the repository and reports when it had
 * drifted.
 * @internal
 */
export const checkPluginMarketplace = Effect.fn("checkPluginMarketplace")(
  function* checkPluginMarketplace(root: string) {
    const files = yield* RepositoryFiles;
    const file = files.join(root, MARKETPLACE_FILE);
    const plugins = yield* pluginsIn(root);
    if (!Arr.isReadonlyArrayNonEmpty(plugins)) {
      return yield* withoutPlugins(file);
    }
    const header = yield* ownerIn(root);
    if (Option.isNone(header)) {
      return [
        problem(
          files.join(root, PACKAGE_JSON_FILE),
          `Workspaces ship Claude Code plugins, so ${MARKETPLACE_FILE} lists them. Add "author" to the root ${PACKAGE_JSON_FILE}; it becomes the marketplace owner.`,
        ),
      ];
    }
    const text = yield* encodeMarketplace({ ...header.value, plugins });
    return yield* rewrite(file, `${text}\n`);
  },
);
