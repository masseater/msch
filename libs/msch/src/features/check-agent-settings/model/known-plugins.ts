import { Array as Arr, Effect, Option, Record as Rec, Schema, pipe } from "effect";

import { ownerSettings } from "#/shared/lib/owner-settings.ts";
import type { AgentMarketplace } from "#/shared/lib/owner-settings.ts";
import { problemInFile } from "#/shared/lib/problem.ts";
import type { Problem, RuleName } from "#/shared/lib/problem.ts";
import { RepositoryFiles } from "#/shared/lib/repository-files.ts";

const RULE: RuleName = "known-plugins";
const SETTINGS_FILE = ".claude/settings.json";
const GITHUB = "github";

const Source = Schema.Struct({ source: Schema.String, repo: Schema.optionalKey(Schema.String) });
const KnownMarketplace = Schema.Struct({ source: Source });
const Marketplaces = Schema.Record(Schema.String, KnownMarketplace);
const Plugins = Schema.Record(Schema.String, Schema.Boolean);
const SettingsSchema = Schema.Struct({
  extraKnownMarketplaces: Schema.optionalKey(Marketplaces),
  enabledPlugins: Schema.optionalKey(Plugins),
});
const decodeSettings = Schema.decodeUnknownOption(Schema.fromJsonString(SettingsSchema));

type Settings = typeof SettingsSchema.Type;

const problem = problemInFile(RULE);

const fromGithub =
  (repository: string) =>
  ({ source }: typeof KnownMarketplace.Type): boolean =>
    source.source === GITHUB && source.repo === repository;

const marketplaceKnown = (marketplace: AgentMarketplace, settings: Settings): boolean =>
  pipe(
    Option.fromUndefinedOr(settings.extraKnownMarketplaces),
    Option.flatMap(Rec.get(marketplace.name)),
    Option.exists(fromGithub(marketplace.repository)),
  );

const pluginEnabled =
  (settings: Settings) =>
  (plugin: string): boolean =>
    pipe(
      Option.fromUndefinedOr(settings.enabledPlugins),
      Option.flatMap(Rec.get(plugin)),
      Option.getOrElse(() => false),
    );

const marketplaceProblems = (
  marketplace: AgentMarketplace,
  file: string,
  settings: Settings,
): readonly Problem[] => {
  if (marketplaceKnown(marketplace, settings)) {
    return [];
  }
  return [
    problem(
      file,
      `Agents miss the owner's own tools when the ${marketplace.name} marketplace is not known. Add "extraKnownMarketplaces": { "${marketplace.name}": { "source": { "source": "${GITHUB}", "repo": "${marketplace.repository}" } } }.`,
    ),
  ];
};

const pluginProblems = (
  marketplace: AgentMarketplace,
  file: string,
  settings: Settings,
): readonly Problem[] => {
  const enabled = pluginEnabled(settings);
  return pipe(
    marketplace.plugins,
    Arr.map((name) => `${name}@${marketplace.name}`),
    Arr.filter((plugin) => !enabled(plugin)),
    Arr.map((plugin) =>
      problem(file, `Enable "${plugin}" in "enabledPlugins" so every session gets it.`),
    ),
  );
};

/** @internal */
export const checkKnownPlugins = Effect.fn("checkKnownPlugins")(function* checkKnownPlugins(
  root: string,
) {
  const files = yield* RepositoryFiles;
  const { marketplace } = yield* ownerSettings(root);
  const file = files.join(root, SETTINGS_FILE);
  const text = yield* files.readFile(file);
  const settings = pipe(
    text,
    Option.flatMap(decodeSettings),
    Option.getOrElse((): Settings => ({})),
  );
  return [
    ...marketplaceProblems(marketplace, file, settings),
    ...pluginProblems(marketplace, file, settings),
  ];
});
