import { PACKAGE_JSON_FILE } from "@r_masseater/node-repo/kestrion";
import { decodePackageJson } from "@r_masseater/node-repo/kestrion/npm";
import { resolvedViteConfig as resolvedConfig } from "@r_masseater/node-repo/vite-config";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import {
  Array as Arr,
  Effect,
  Option,
  Predicate,
  Record as Rec,
  Schema,
  String as Str,
  pipe,
} from "effect";

/**
 * Config file where a workspace sets how it is packed.
 * @hime5 msch.published.config-file
 */
const CONFIG_FILE = "vite.config.ts";

/**
 * Separates the parts of a path.
 * @hime5 msch.published.separator
 */
const SEPARATOR = "/";

/**
 * How many workspace configs are read at once.
 * @hime5 msch.published.read-concurrency
 */
const READ_CONCURRENCY = 16;

/**
 * Extension of a TypeScript entry, dropped to name the entry.
 * @hime5 msch.published.source-extension
 */
const SOURCE_EXTENSION = /\.[cm]?tsx?$/u;

/**
 * Bytes in a byte.
 * @hime5 msch.published.byte
 */
const BYTE = 1;

/**
 * Bytes in a kilobyte, as npm counts them.
 * @hime5 msch.published.kilobyte
 */
const KILOBYTE = 1000;

/**
 * Bytes in a megabyte, as npm counts them.
 * @hime5 msch.published.megabyte
 */
const MEGABYTE = 1_000_000;

/**
 * Size units an install budget may be written in, with their bytes.
 * @hime5 msch.published.unit-bytes
 */
const UNIT_BYTES = [
  ["B", BYTE],
  ["kB", KILOBYTE],
  ["MB", MEGABYTE],
] as const;

/** Shape of an install budget written as an amount and a unit. */
const SizeText = Schema.TemplateLiteralParser([
  Schema.Finite,
  " ",
  Schema.Literals(["B", "kB", "MB"]),
]);

/** Shape of the entries a pack setting builds, as one path, a list or named paths. */
export const PackEntry = Schema.Union([
  Schema.String,
  Schema.Array(Schema.String),
  Schema.Record(Schema.String, Schema.String),
]);

/** Shape of a dependency pattern to bundle, as a name or a regular expression. */
const BundledPattern = Schema.Union([Schema.String, Schema.instanceOf(RegExp)]);

/** Shape of the dependencies a pack always bundles. */
const AlwaysBundle = Schema.Union([BundledPattern, Schema.Array(BundledPattern)]);

/** Shape of the dependency settings of a pack. */
const PackDeps = Schema.Struct({ alwaysBundle: Schema.optional(AlwaysBundle) });

/** Shape of one pack setting, read for its entries and bundled dependencies. */
const PackSettings = Schema.Struct({
  entry: Schema.optional(PackEntry),
  deps: Schema.optional(PackDeps),
});

/** Shape of the pack setting, one or several. */
const PackList = Schema.Union([PackSettings, Schema.Array(PackSettings)]);

/** Tells whether pack entries are written as a list of paths. */
const isEntryList = Schema.is(Schema.Array(Schema.String));

/** Shape of a resolved Vite config, read for its pack setting. */
const PackConfig = Schema.Struct({ pack: Schema.optional(PackList) });

/** Shape of a resolved Vite config, read for its install size budget. */
const BudgetConfig = Schema.Struct({
  msch: Schema.Struct({ publish: Schema.Struct({ installSize: SizeText }) }),
});

/** Base for errors that name the config file they are about. */
const taggedError = Schema.TaggedError;

class WorkspaceConfigUnreadable extends taggedError<
  WorkspaceConfigUnreadable,
  { readonly brand: unique symbol }
>()("WorkspaceConfigUnreadable", { file: Schema.String }) {}

/** One entry a package builds, with the name it is published under and its source. */
export interface PackEntrySource {
  readonly name: string;
  readonly source: string;
}

/** A public workspace that packs itself, with its entries and bundled dependencies. */
export interface PackedWorkspace {
  readonly directory: string;
  readonly configFile: string;
  readonly packEntries: readonly PackEntrySource[];
  readonly alwaysBundle: readonly (string | RegExp)[];
}

/** A packed workspace with the install size it may reach. */
export interface PublishedWorkspace extends PackedWorkspace {
  readonly installSize: string;
  readonly installBudget: number;
}

/** Bytes in a size unit. */
const bytesPer = (unit: string): number =>
  pipe(
    UNIT_BYTES,
    Arr.findFirst(([name]) => name === unit),
    Option.map(([, bytes]) => bytes),
    Option.getOrElse(() => Number.NaN),
  );

/** Names a pack entry after its file. */
const nameOf = (source: string): string =>
  pipe(
    Str.split(source, SEPARATOR),
    Arr.last,
    Option.getOrElse(() => source),
    Str.replace(SOURCE_EXTENSION, ""),
  );

/** Lists the entries a pack setting builds, whichever form it is written in. */
export const entriesOf = (entry: typeof PackEntry.Type): readonly PackEntrySource[] => {
  if (Predicate.isString(entry)) {
    return [{ name: nameOf(entry), source: entry }];
  }
  if (isEntryList(entry)) {
    return pipe(
      entry,
      Arr.map((source) => ({ name: nameOf(source), source })),
    );
  }
  return pipe(
    Rec.toEntries(entry),
    Arr.map(([name, source]) => ({ name, source })),
  );
};

/** Lists the pack settings of a config. */
const packSettingsOf = (pack: typeof PackConfig.Type.pack): readonly (typeof PackSettings.Type)[] =>
  pipe(
    Option.fromUndefinedOr(pack),
    Option.map(Arr.ensure),
    Option.getOrElse((): readonly (typeof PackSettings.Type)[] => []),
  );

/** Lists every entry the pack settings build. */
const packEntriesOf = (pack: typeof PackConfig.Type.pack): readonly PackEntrySource[] =>
  pipe(
    packSettingsOf(pack),
    Arr.flatMap((setting) =>
      pipe(
        Option.fromUndefinedOr(setting.entry),
        Option.match({ onNone: () => [], onSome: entriesOf }),
      ),
    ),
  );

/** Lists the dependencies the pack settings always bundle. */
const alwaysBundleOf = (pack: typeof PackConfig.Type.pack): readonly (string | RegExp)[] =>
  pipe(
    packSettingsOf(pack),
    Arr.flatMap((setting) =>
      pipe(
        Option.fromUndefinedOr(setting.deps),
        Option.flatMap((deps) => Option.fromUndefinedOr(deps.alwaysBundle)),
        Option.map(Arr.ensure),
        Option.getOrElse((): readonly (string | RegExp)[] => []),
      ),
    ),
    Arr.dedupe,
  );

/** Loads a workspace's Vite config with its shared settings applied. */
const settingsIn = Effect.fn("settingsIn")(function* settingsIn(file: string) {
  const config = yield* Effect.tryPromise({
    try: () => resolvedConfig(file),
    catch: () => WorkspaceConfigUnreadable.make({ file }),
  }).pipe(Effect.option);
  return config;
});

/** Tells whether a workspace's package is public. */
const isPublicPackage = Effect.fn("isPublicPackage")(function* isPublicPackage(directory: string) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(files.join(directory, PACKAGE_JSON_FILE));
  return pipe(
    text,
    Option.flatMap(decodePackageJson),
    Option.exists((manifest) => manifest.private !== true),
  );
});

/** Describes a packed workspace from its resolved config. */
const packedWorkspaceOf =
  (directory: string, configFile: string, join: (source: string) => string) =>
  ({ pack }: typeof PackConfig.Type): PackedWorkspace => ({
    directory,
    configFile,
    packEntries: pipe(
      packEntriesOf(pack),
      Arr.map((entry) => ({ name: entry.name, source: join(entry.source) })),
    ),
    alwaysBundle: alwaysBundleOf(pack),
  });

/** Reads the install size budget of a workspace in bytes. */
const budgetOf = ({
  msch,
}: typeof BudgetConfig.Type): Pick<PublishedWorkspace, "installSize" | "installBudget"> => {
  const [amount, , unit] = msch.publish.installSize;
  return { installSize: `${amount} ${unit}`, installBudget: amount * bytesPer(unit) };
};

/** Reads a workspace's pack settings, if it is public. */
const packedIn = Effect.fn("packedIn")(function* packedIn(root: string, configName: string) {
  const files = yield* RepositoryFiles;
  const configFile = files.join(root, configName);
  const directory = files.dirname(configFile);
  const isPublic = yield* isPublicPackage(directory);
  if (!isPublic) {
    return Option.none<readonly [PackedWorkspace, unknown]>();
  }
  const config = yield* settingsIn(configFile);
  return pipe(
    config,
    Option.flatMap((found) =>
      pipe(
        Schema.decodeUnknownOption(PackConfig)(found),
        Option.map(
          packedWorkspaceOf(directory, configFile, (source) => files.join(directory, source)),
        ),
        Option.map((workspace) => [workspace, found] as const),
      ),
    ),
  );
});

/**
 * Lists the Vite configs of the repository's workspaces.
 * @internal
 */
export const workspaceConfigs = Effect.fn("workspaceConfigs")(function* workspaceConfigs(
  root: string,
) {
  const files = yield* RepositoryFiles;
  const names = yield* files.listedFiles(root);
  return pipe(
    names,
    Arr.filter((name) => files.basename(name) === CONFIG_FILE && Str.includes(SEPARATOR)(name)),
  );
});

/** Reads every public workspace that packs itself, with its resolved config. */
const packedPairs = Effect.fn("packedPairs")(function* packedPairs(root: string) {
  const configs = yield* workspaceConfigs(root);
  const found = yield* Effect.forEach(configs, (name) => packedIn(root, name), {
    concurrency: READ_CONCURRENCY,
  });
  return Arr.getSomes(found);
});

/**
 * Lists every public workspace that packs itself.
 * @internal
 */
export const packedWorkspaces = Effect.fn("packedWorkspaces")(function* packedWorkspaces(
  root: string,
) {
  const pairs = yield* packedPairs(root);
  return pipe(
    pairs,
    Arr.map(([workspace]) => workspace),
  );
});

/**
 * Lists every packed workspace that sets an install size budget, which makes it published.
 * @internal
 */
export const publishedWorkspaces = Effect.fn("publishedWorkspaces")(function* publishedWorkspaces(
  root: string,
) {
  const pairs = yield* packedPairs(root);
  return pipe(
    pairs,
    Arr.flatMap(([workspace, config]) =>
      pipe(
        Schema.decodeUnknownOption(BudgetConfig)(config),
        Option.map((budget): PublishedWorkspace => ({ ...workspace, ...budgetOf(budget) })),
        Option.toArray,
      ),
    ),
  );
});
