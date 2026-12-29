import { PACKAGE_JSON_FILE, VITE_CONFIG_FILE } from "@r_masseater/glossary";
import { decodePackageJson } from "@r_masseater/pnpm-files/npm";
import { baseName } from "@r_masseater/quinvaro";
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
import { extname } from "pathe";

import { viteConfigOf } from "#/vite-config/index.ts";

/** @hime5 msch.published.separator */
const SEPARATOR = "/";

/** @hime5 msch.published.read-concurrency */
const READ_CONCURRENCY = 16;

/** @hime5 msch.published.source-extension */
const SOURCE_EXTENSIONS = new Set([".ts", ".tsx", ".mts", ".cts"]);

/** @hime5 msch.published.byte */
const BYTE = 1;

/** @hime5 msch.published.kilobyte */
const KILOBYTE = 1000;

/** @hime5 msch.published.megabyte */
const MEGABYTE = 1_000_000;

/** @hime5 msch.published.unit-bytes */
const UNIT_BYTES = [
  ["B", BYTE],
  ["kB", KILOBYTE],
  ["MB", MEGABYTE],
] as const;

/** @hime5 msch.published.size-text */
const SizeText = Schema.TemplateLiteralParser([
  Schema.Finite,
  " ",
  Schema.Literals(["B", "kB", "MB"]),
]);

/** @hime5 msch.published.pack-entry */
const PackEntry = Schema.Union([
  Schema.String,
  Schema.Array(Schema.String),
  Schema.Record(Schema.String, Schema.String),
]);

/** @internal */
export const decodePackEntry = Schema.decodeUnknownOption(PackEntry);

/** @hime5 msch.published.bundled-pattern */
const BundledPattern = Schema.Union([Schema.String, Schema.instanceOf(RegExp)]);

/** @hime5 msch.published.always-bundle */
const AlwaysBundle = Schema.Union([BundledPattern, Schema.Array(BundledPattern)]);

/** @hime5 msch.published.pack-deps */
const PackDeps = Schema.Struct({
  alwaysBundle: Schema.optional(AlwaysBundle),
  neverBundle: Schema.optional(Schema.Unknown),
});

/** @hime5 msch.published.pack-settings */
const PackSettings = Schema.Struct({
  entry: Schema.optional(PackEntry),
  deps: Schema.optional(PackDeps),
});

/** @hime5 msch.published.pack-list */
const PackList = Schema.Union([PackSettings, Schema.Array(PackSettings)]);

const isEntryList = Schema.is(Schema.Array(Schema.String));

/** @hime5 msch.published.pack-config */
const PackConfig = Schema.Struct({ pack: Schema.optional(PackList) });

/** @hime5 msch.published.budget-config */
const BudgetConfig = Schema.Struct({
  msch: Schema.Struct({ publish: Schema.Struct({ installSize: SizeText }) }),
});

/** @hime5 msch.published.pack-entry-source */
export interface PackEntrySource {
  readonly name: string;
  readonly source: string;
}

/** @hime5 msch.published.packed-workspace */
export interface PackedWorkspace {
  readonly directory: string;
  readonly configFile: string;
  readonly packEntries: readonly PackEntrySource[];
  readonly alwaysBundle: readonly (string | RegExp)[];
  readonly neverBundle: readonly (string | RegExp)[];
}

/** @hime5 msch.published.published-workspace */
export interface PublishedWorkspace extends PackedWorkspace {
  readonly installSize: string;
  readonly installBudget: number;
}

const bytesPer = (unit: string): number =>
  pipe(
    UNIT_BYTES,
    Arr.findFirst(([name]) => name === unit),
    Option.map(([, bytes]) => bytes),
    Option.getOrElse(() => Number.NaN),
  );

/** @hime5 msch.published.start */
const START = 0;

const nameOf = (source: string): string => {
  const file = baseName(source);
  const extension = extname(file);
  if (!SOURCE_EXTENSIONS.has(extension)) {
    return file;
  }
  return Str.slice(START, file.length - extension.length)(file);
};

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

const packSettingsOf = (pack: typeof PackConfig.Type.pack): readonly (typeof PackSettings.Type)[] =>
  pipe(
    Option.fromUndefinedOr(pack),
    Option.map(Arr.ensure),
    Option.getOrElse((): readonly (typeof PackSettings.Type)[] => []),
  );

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

const isBundledPattern = Schema.is(BundledPattern);

const patternsOf = (
  pack: typeof PackConfig.Type.pack,
  key: keyof typeof PackDeps.Type,
): readonly (string | RegExp)[] =>
  pipe(
    packSettingsOf(pack),
    Arr.flatMap((setting) =>
      pipe(
        Option.fromUndefinedOr(setting.deps),
        Option.flatMap((deps) => Option.fromUndefinedOr(deps[key])),
        Option.map(Arr.ensure),
        Option.getOrElse((): readonly unknown[] => []),
      ),
    ),
    Arr.filter(isBundledPattern),
    Arr.dedupe,
  );

const settingsIn = Effect.fn(function* settingsIn(file: string) {
  const config = yield* viteConfigOf(file).pipe(Effect.option);
  return config;
});

const isPublicPackage = Effect.fn(function* isPublicPackage(directory: string) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(files.join(directory, PACKAGE_JSON_FILE));
  return pipe(
    text,
    Option.flatMap(decodePackageJson),
    Option.exists((manifest) => manifest.private !== true),
  );
});

const packedWorkspaceOf =
  (directory: string, configFile: string, join: (source: string) => string) =>
  ({ pack }: typeof PackConfig.Type): PackedWorkspace => ({
    directory,
    configFile,
    packEntries: pipe(
      packEntriesOf(pack),
      Arr.map((entry) => ({ name: entry.name, source: join(entry.source) })),
    ),
    alwaysBundle: patternsOf(pack, "alwaysBundle"),
    neverBundle: patternsOf(pack, "neverBundle"),
  });

const budgetOf = ({
  msch,
}: typeof BudgetConfig.Type): Pick<PublishedWorkspace, "installSize" | "installBudget"> => {
  const [amount, , unit] = msch.publish.installSize;
  return { installSize: `${amount} ${unit}`, installBudget: amount * bytesPer(unit) };
};

const packedIn = Effect.fn(function* packedIn(root: string, configName: string) {
  const files = yield* RepositoryFiles;
  const configFile = files.join(root, configName);
  const directory = files.dirname(configFile);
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

/** @internal */
export const workspaceConfigs = Effect.fn(function* workspaceConfigs(root: string) {
  const files = yield* RepositoryFiles;
  const names = yield* files.listedFiles(root);
  return pipe(
    names,
    Arr.filter(
      (name) => files.basename(name) === VITE_CONFIG_FILE && Str.includes(SEPARATOR)(name),
    ),
  );
});

const publicConfigs = Effect.fn(function* publicConfigs(
  root: string,
  directories: readonly string[],
) {
  const files = yield* RepositoryFiles;
  const configs = yield* workspaceConfigs(root);
  const asked = pipe(
    configs,
    Arr.filter(
      (name) =>
        Arr.isReadonlyArrayEmpty(directories) || Arr.contains(directories, files.dirname(name)),
    ),
  );
  return yield* Effect.filter(
    asked,
    (name) => isPublicPackage(files.join(root, files.dirname(name))),
    {
      concurrency: READ_CONCURRENCY,
    },
  );
});

/** @internal */
export const publicDirectories = Effect.fn(function* publicDirectories(root: string) {
  const files = yield* RepositoryFiles;
  const configs = yield* publicConfigs(root, []);
  return pipe(
    configs,
    Arr.map((name) => files.dirname(name)),
  );
});

const packedPairs = Effect.fn(function* packedPairs(root: string, directories: readonly string[]) {
  const configs = yield* publicConfigs(root, directories);
  const found = yield* Effect.forEach(configs, (name) => packedIn(root, name), {
    concurrency: READ_CONCURRENCY,
  });
  return Arr.getSomes(found);
});

/** @internal */
export const packedWorkspaces = Effect.fn(function* packedWorkspaces(
  root: string,
  directories: readonly string[],
) {
  const pairs = yield* packedPairs(root, directories);
  return pipe(
    pairs,
    Arr.map(([workspace]) => workspace),
  );
});

/** @internal */
export const publishedWorkspaces = Effect.fn(function* publishedWorkspaces(root: string) {
  const pairs = yield* packedPairs(root, []);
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
