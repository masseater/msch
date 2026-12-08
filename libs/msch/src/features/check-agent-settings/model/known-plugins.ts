import { problemInFile } from "@r_masseater/repo-kit/problem";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Record as Rec, Schema, pipe } from "effect";

import { repositoryOrigin, slugOf } from "#/shared/lib/repository-origin.ts";

/**
 * Rule reported when the Claude Code settings trust the repository's own marketplace but leave one
 * of its plugins off.
 * @hime5 msch.known-plugins.rule
 */
const RULE: RuleName = "known-plugins";

/**
 * Project Claude Code settings that list known marketplaces and enabled plugins.
 * @hime5 msch.known-plugins.settings-file
 */
const SETTINGS_FILE = ".claude/settings.json";

/**
 * Marketplace manifest that lists the plugins the repository publishes.
 * @hime5 msch.known-plugins.marketplace-file
 */
const MARKETPLACE_FILE = ".claude-plugin/marketplace.json";

/**
 * Marketplace source kind that points at a GitHub repository.
 * @hime5 msch.known-plugins.github
 */
const GITHUB = "github";

/** Where a known marketplace is fetched from, with the repository slug for GitHub sources. */
const Source = Schema.Struct({ source: Schema.String, repo: Schema.optionalKey(Schema.String) });

/** Marketplace entry of the settings' extra known marketplaces. */
const KnownMarketplace = Schema.Struct({ source: Source });

/** Extra known marketplaces of the settings, keyed by marketplace name. */
const Marketplaces = Schema.Record(Schema.String, KnownMarketplace);

/** Plugins of the settings mapped to whether they are turned on. */
const Plugins = Schema.Record(Schema.String, Schema.Boolean);

/** Part of the Claude Code project settings this check reads. */
const SettingsSchema = Schema.Struct({
  extraKnownMarketplaces: Schema.optionalKey(Marketplaces),
  enabledPlugins: Schema.optionalKey(Plugins),
});

/** Parses the settings text, giving nothing when it is not valid. */
const decodeSettings = Schema.decodeUnknownOption(Schema.fromJsonString(SettingsSchema));

/** Part of the repository's marketplace manifest this check reads: its name and plugin names. */
const MarketplaceSchema = Schema.Struct({
  name: Schema.String,
  plugins: Schema.Array(Schema.Struct({ name: Schema.String })),
});

/** Parses the marketplace manifest text, giving nothing when it is not valid. */
const decodeMarketplace = Schema.decodeUnknownOption(Schema.fromJsonString(MarketplaceSchema));

/** Decoded Claude Code project settings. */
type Settings = typeof SettingsSchema.Type;

/** Decoded marketplace that the repository itself publishes. */
type OwnMarketplace = typeof MarketplaceSchema.Type;

/** Builds a finding of this rule in a given file. */
const problem = problemInFile(RULE);

/** Tells whether the settings register the repository's own marketplace from its GitHub origin. */
const knownFrom = (repository: string, marketplace: OwnMarketplace, settings: Settings): boolean =>
  pipe(
    Option.fromUndefinedOr(settings.extraKnownMarketplaces),
    Option.flatMap(Rec.get(marketplace.name)),
    Option.exists(({ source }) => source.source === GITHUB && source.repo === repository),
  );

/** Tells whether the settings turn a plugin on, counting an absent entry as off. */
const pluginEnabled =
  (settings: Settings) =>
  (plugin: string): boolean =>
    pipe(
      Option.fromUndefinedOr(settings.enabledPlugins),
      Option.flatMap(Rec.get(plugin)),
      Option.getOrElse(() => false),
    );

/** Reports each plugin of the repository's own marketplace that the settings leave off. */
const pluginProblems = (
  marketplace: OwnMarketplace,
  file: string,
  settings: Settings,
): readonly Problem[] => {
  const enabled = pluginEnabled(settings);
  return pipe(
    marketplace.plugins,
    Arr.map(({ name }) => `${name}@${marketplace.name}`),
    Arr.filter((plugin) => !enabled(plugin)),
    Arr.map((plugin) =>
      problem(
        file,
        `The settings know this repository's own ${marketplace.name} marketplace but leave "${plugin}" off. Enable it in "enabledPlugins" so every session here gets it.`,
      ),
    ),
  );
};

/**
 * Makes sessions in a repository that publishes plugins get all of them, by reporting plugins its
 * settings do not enable.
 * @internal
 */
export const checkKnownPlugins = Effect.fn("checkKnownPlugins")(function* checkKnownPlugins(
  root: string,
) {
  const files = yield* RepositoryFiles;
  const origin = yield* repositoryOrigin(root);
  const manifest = yield* files.readFile(files.join(root, MARKETPLACE_FILE));
  const file = files.join(root, SETTINGS_FILE);
  const text = yield* files.readFile(file);
  const settings = pipe(
    text,
    Option.flatMap(decodeSettings),
    Option.getOrElse((): Settings => ({})),
  );
  const marketplace = pipe(manifest, Option.flatMap(decodeMarketplace));
  return pipe(
    Option.all({ origin, marketplace }),
    Option.filter(({ origin: found, marketplace: listed }) =>
      knownFrom(slugOf(found), listed, settings),
    ),
    Option.match({
      onNone: (): readonly Problem[] => [],
      onSome: ({ marketplace: listed }) => pluginProblems(listed, file, settings),
    }),
  );
});
