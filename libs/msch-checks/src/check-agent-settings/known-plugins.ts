import { repositoryOrigin, slugOf } from "@r_masseater/msch-workspace/repository-origin";
import { problemInFile } from "@r_masseater/repo-kit/problem";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Record as Rec, Schema, pipe } from "effect";

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.known-plugins.rule */
const RULE: RuleName = "known-plugins";

/** @hime5 msch.known-plugins.settings-file */
const SETTINGS_FILE = ".claude/settings.json";

/** @hime5 msch.known-plugins.marketplace-file */
const MARKETPLACE_FILE = ".claude-plugin/marketplace.json";

/** @hime5 msch.known-plugins.github */
const GITHUB = "github";

/** @hime5 msch.known-plugins.source */
const Source = Schema.Struct({ source: Schema.String, repo: Schema.optionalKey(Schema.String) });

/** @hime5 msch.known-plugins.known-marketplace */
const KnownMarketplace = Schema.Struct({ source: Source });

/** @hime5 msch.known-plugins.marketplaces */
const Marketplaces = Schema.Record(Schema.String, KnownMarketplace);

/** @hime5 msch.known-plugins.plugins */
const Plugins = Schema.Record(Schema.String, Schema.Boolean);

/** @hime5 msch.known-plugins.settings-schema */
const SettingsSchema = Schema.Struct({
  extraKnownMarketplaces: Schema.optionalKey(Marketplaces),
  enabledPlugins: Schema.optionalKey(Plugins),
});

const decodeSettings = Schema.decodeUnknownOption(Schema.fromJsonString(SettingsSchema));

/** @hime5 msch.known-plugins.marketplace-schema */
const MarketplaceSchema = Schema.Struct({
  name: Schema.String,
  plugins: Schema.Array(Schema.Struct({ name: Schema.String })),
});

const decodeMarketplace = Schema.decodeUnknownOption(Schema.fromJsonString(MarketplaceSchema));

type Settings = typeof SettingsSchema.Type;

type OwnMarketplace = typeof MarketplaceSchema.Type;

const problem = problemInFile(RULE);

const knownFrom = (repository: string, marketplace: OwnMarketplace, settings: Settings): boolean =>
  pipe(
    Option.fromUndefinedOr(settings.extraKnownMarketplaces),
    Option.flatMap(Rec.get(marketplace.name)),
    Option.exists(({ source }) => source.source === GITHUB && source.repo === repository),
  );

const pluginEnabled =
  (settings: Settings) =>
  (plugin: string): boolean =>
    pipe(
      Option.fromUndefinedOr(settings.enabledPlugins),
      Option.flatMap(Rec.get(plugin)),
      Option.getOrElse(() => false),
    );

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

/** @internal */
export const checkKnownPlugins = Effect.fn(function* checkKnownPlugins(root: string) {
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
