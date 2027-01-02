import { PACKAGE_JSON_FILE } from "@r_masseater/glossary";
import { workspaceProjects } from "@r_masseater/msch-workspace/workspace";
import { withoutPrefix } from "@r_masseater/quinvaro";
import { problemInFile } from "@r_masseater/repo-kit/problem";
import type { problemAtPosition } from "@r_masseater/repo-kit/problem";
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

type WorkspaceProject = Effect.Success<ReturnType<typeof workspaceProjects>>[number];

type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.plugin-marketplace.rule */
const RULE: RuleName = "plugin-marketplace";

/** @hime5 msch.plugin-marketplace.plugin-directory */
const PLUGIN_DIRECTORY = ".claude-plugin";

/** @hime5 msch.plugin-marketplace.plugin-file */
const PLUGIN_FILE = `${PLUGIN_DIRECTORY}/plugin.json`;

/** @hime5 msch.plugin-marketplace.marketplace-file */
const MARKETPLACE_FILE = `${PLUGIN_DIRECTORY}/marketplace.json`;

/** @hime5 msch.plugin-marketplace.settings-file */
const SETTINGS_FILE = ".claude/settings.json";

/** @hime5 msch.plugin-marketplace.github-source */
const GITHUB_SOURCE = "github";

/** @hime5 msch.plugin-marketplace.indent */
const INDENT = 2;

/** @hime5 msch.plugin-marketplace.owner-schema */
const OwnerSchema = Schema.Struct({ name: Schema.String, url: Schema.optionalKey(Schema.String) });

/** @hime5 msch.plugin-marketplace.person */
const Person = Schema.Union([Schema.String, OwnerSchema]);

/** @hime5 msch.plugin-marketplace.root-manifest */
const RootManifest = Schema.fromJsonString(
  Schema.Struct({
    name: Schema.String,
    description: Schema.optionalKey(Schema.String),
    author: Schema.optionalKey(Person),
  }),
);

/** @hime5 msch.plugin-marketplace.marketplace-source */
const MarketplaceSource = Schema.Struct({
  source: Schema.String,
  repo: Schema.optionalKey(Schema.String),
});

/** @hime5 msch.plugin-marketplace.known-marketplace */
const KnownMarketplace = Schema.Struct({ source: MarketplaceSource });

/** @hime5 msch.plugin-marketplace.known-marketplaces */
const KnownMarketplaces = Schema.Record(Schema.String, KnownMarketplace);

/** @hime5 msch.plugin-marketplace.settings-manifest */
const SettingsManifest = Schema.fromJsonString(
  Schema.Struct({
    extraKnownMarketplaces: Schema.optionalKey(KnownMarketplaces),
  }),
);

/** @hime5 msch.plugin-marketplace.dependency */
const Dependency = Schema.Union([
  Schema.String,
  Schema.Struct({ name: Schema.String, marketplace: Schema.optionalKey(Schema.String) }),
]);

/** @hime5 msch.plugin-marketplace.plugin-manifest */
const PluginManifest = Schema.fromJsonString(
  Schema.Struct({
    name: Schema.String,
    dependencies: Dependency.pipe(Schema.Array, Schema.optionalKey),
  }),
);

/** @hime5 msch.plugin-marketplace.npm-source */
const NpmSource = Schema.Struct({ source: Schema.Literal("npm"), package: Schema.String });

/** @hime5 msch.plugin-marketplace.plugin-schema */
const PluginSchema = Schema.Struct({
  name: Schema.String,
  source: Schema.Union([Schema.String, NpmSource]),
  description: Schema.String,
});

/** @hime5 msch.plugin-marketplace.metadata-schema */
const MetadataSchema = Schema.Struct({ description: Schema.String });

/** @hime5 msch.plugin-marketplace.marketplace */
const Marketplace = Schema.fromJsonString(
  Schema.Struct({
    name: Schema.String,
    owner: OwnerSchema,
    metadata: Schema.optionalKey(MetadataSchema),
    allowCrossMarketplaceDependenciesOn: Schema.String.pipe(Schema.Array, Schema.optionalKey),
    plugins: Schema.Array(PluginSchema),
  }),
  { space: INDENT },
);

const decodeRoot = Schema.decodeUnknownOption(RootManifest);

const decodeSettings = Schema.decodeUnknownOption(SettingsManifest);

const decodePlugin = Schema.decodeUnknownOption(PluginManifest);

const encodeMarketplace = Schema.encodeEffect(Marketplace);

/** @hime5 msch.plugin-marketplace.json */
const Json = Schema.fromJsonString(Schema.Unknown, { space: INDENT });

const reformat = (text: string): Option.Option<string> =>
  pipe(text, Schema.decodeOption(Json), Option.flatMap(Schema.encodeOption(Json)));

type Plugin = typeof PluginSchema.Type;

type Owner = typeof OwnerSchema.Type;

/** @hime5 msch.plugin-marketplace.start */
const START = 0;

/** @hime5 msch.plugin-marketplace.head */
const HEAD = 1;

/** @hime5 msch.plugin-marketplace.after-mark */
const AFTER_MARK = 1;

/** @hime5 msch.plugin-marketplace.before-tail */
const BEFORE_TAIL = -1;

const stripLeadingAt = withoutPrefix("@");

const trimDashes = (text: string): string => {
  let result = text;
  while (Str.startsWith("-")(result)) {
    result = Str.slice(HEAD)(result);
  }
  while (Str.endsWith("-")(result)) {
    result = Str.slice(START, BEFORE_TAIL)(result);
  }
  return result;
};

const marketplaceName = (packageName: string): string =>
  pipe(
    Str.toLowerCase(packageName),
    stripLeadingAt,
    Str.replaceAll(/[^a-z0-9]+/gu, "-"),
    trimDashes,
  );

const ownerOf = (author: typeof Person.Type): Owner => {
  if (Predicate.isString(author)) {
    return { name: author };
  }
  return author;
};

const sourceOf = (project: WorkspaceProject): Plugin["source"] =>
  pipe(
    project.packageName,
    Option.filter(() => project.published),
    Option.match({
      onNone: (): Plugin["source"] => `./${project.directory}`,
      onSome: (name): Plugin["source"] => ({ source: "npm", package: name }),
    }),
  );

const marketplaceOf = (dependency: typeof Dependency.Type): Option.Option<string> => {
  if (Predicate.isString(dependency)) {
    return pipe(dependency, Str.split("@"), Arr.get(AFTER_MARK));
  }
  return Option.fromUndefinedOr(dependency.marketplace);
};

/** @hime5 msch.plugin-marketplace.found */
interface Found {
  readonly plugin: Plugin;
  readonly marketplaces: readonly string[];
}

const pluginIn = Effect.fn(function* pluginIn(root: string, project: WorkspaceProject) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(files.join(root, project.directory, PLUGIN_FILE));
  return pipe(
    text,
    Option.flatMap(decodePlugin),
    Option.map(({ name, dependencies = [] }): Found => ({
      plugin: {
        name,
        source: sourceOf(project),
        description: Option.getOrElse(project.description, () => ""),
      } satisfies Plugin,
      marketplaces: pipe(dependencies, Arr.map(marketplaceOf), Arr.getSomes),
    })),
  );
});

/** @hime5 msch.plugin-marketplace.listing */
interface Listing {
  readonly allowCrossMarketplaceDependenciesOn?: readonly string[];
  readonly plugins: readonly Plugin[];
}

const listing = (own: string, found: readonly Found[]): Listing => {
  const allowed = pipe(
    found,
    Arr.flatMap(({ marketplaces }) => marketplaces),
    Arr.filter((marketplace) => marketplace !== own),
    Arr.dedupe,
    Arr.sortBy(Order.String),
  );
  return {
    ...pipe(
      Option.liftPredicate(allowed, Arr.isReadonlyArrayNonEmpty),
      Option.match({
        onNone: () => ({}),
        onSome: (names) => ({ allowCrossMarketplaceDependenciesOn: names }),
      }),
    ),
    plugins: pipe(
      found,
      Arr.map(({ plugin }) => plugin),
    ),
  };
};

const problem = problemInFile(RULE);

const pluginsIn = Effect.fn(function* pluginsIn(root: string) {
  const projects = yield* workspaceProjects(root);
  const found = yield* Effect.forEach(projects, (project) => pluginIn(root, project), {
    concurrency: "unbounded",
  });
  return Arr.getSomes(found);
});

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

const configuredNameIn = Effect.fn(function* configuredNameIn(root: string, repository: string) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(files.join(root, SETTINGS_FILE));
  return pipe(
    text,
    Option.flatMap(decodeSettings),
    Option.flatMap(({ extraKnownMarketplaces }) => Option.fromUndefinedOr(extraKnownMarketplaces)),
    Option.flatMap((marketplaces) =>
      pipe(
        Rec.toEntries(marketplaces),
        Arr.findFirst(
          ([, { source }]) => source.source === GITHUB_SOURCE && source.repo === repository,
        ),
      ),
    ),
    Option.map(([key]) => key),
  );
});

const ownerIn = Effect.fn(function* ownerIn(root: string) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(files.join(root, PACKAGE_JSON_FILE));
  const rootManifest = pipe(
    text,
    Option.flatMap(decodeRoot),
    Option.flatMap(({ name, description, author }) =>
      pipe(
        Option.fromUndefinedOr(author),
        Option.map((found) => ({ name, description, owner: ownerOf(found) })),
      ),
    ),
  );
  if (Option.isNone(rootManifest)) {
    return Option.none();
  }
  const { name, description, owner } = rootManifest.value;
  const configured = yield* configuredNameIn(root, `${owner.name}/${name}`);
  return Option.some({
    name: pipe(
      configured,
      Option.getOrElse(() => name),
      marketplaceName,
    ),
    owner,
    ...described(description),
  });
});

const rewrite = Effect.fn(function* rewrite(file: string, expected: string) {
  const files = yield* RepositoryFiles;
  const written = yield* files.readFile(file);
  const laidOut = pipe(written, Option.flatMap(reformat));
  if (Option.isSome(laidOut) && Option.getOrNull(reformat(expected)) === laidOut.value) {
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

const withoutPlugins = Effect.fn(function* withoutPlugins(file: string) {
  const files = yield* RepositoryFiles;
  const present = yield* files.exists(file);
  if (!present) {
    return [];
  }
  return [problem(file, `No workspace has ${PLUGIN_FILE}. Delete ${MARKETPLACE_FILE}.`)];
});

/** @internal */
export const checkPluginMarketplace = Effect.fn(function* checkPluginMarketplace(root: string) {
  const files = yield* RepositoryFiles;
  const file = files.join(root, MARKETPLACE_FILE);
  const found = yield* pluginsIn(root);
  if (!Arr.isReadonlyArrayNonEmpty(found)) {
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
  const text = yield* encodeMarketplace({
    ...header.value,
    ...listing(header.value.name, found),
  });
  return yield* rewrite(file, `${text}\n`);
});
