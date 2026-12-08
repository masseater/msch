import { PACKAGE_JSON_FILE } from "@r_masseater/node-repo/kestrion";
import { resolvedViteConfig as resolvedConfig } from "@r_masseater/node-repo/vite-config";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Schema, String as Str, pipe } from "effect";

import { positionOf } from "#/shared/lib/text-position.ts";
import { publishedManifestOf } from "#/shared/package/index.ts";

/**
 * Rule that requires a published package's pack to run publint in strict mode.
 * @hime5 msch.pack-settings.rule
 */
const RULE: RuleName = "pack-publint";

/**
 * File beside a published manifest that holds the workspace's pack settings.
 * @hime5 msch.pack-settings.config-file
 */
const CONFIG_FILE = "vite.config.ts";

/**
 * Text whose position in the config marks where the finding is placed.
 * @hime5 msch.pack-settings.pack-key
 */
const PACK_KEY = "pack:";

/**
 * Offset used when the config has no pack entry, placing the finding at the file's beginning.
 * @hime5 msch.pack-settings.start
 */
const START = 0;

/**
 * How many manifests are read at once while looking for published packages.
 * @hime5 msch.pack-settings.read-concurrency
 */
const READ_CONCURRENCY = 16;

/**
 * Git pathspecs that leave vendored and generated manifests out of the search.
 * @hime5 msch.pack-settings.excluded
 */
const EXCLUDED: readonly string[] = [
  ":(exclude,attr:linguist-vendored)",
  ":(exclude,attr:linguist-generated)",
];

/** Shape of a pack entry that runs publint with strict set to true. */
const StrictPack = Schema.Struct({ publint: Schema.Struct({ strict: Schema.Literal(true) }) });

/** Tells whether one pack entry turns on strict publint. */
const isStrict = Schema.is(StrictPack);

/** Resolved Vite config reduced to its optional pack entry. */
const PackConfig = Schema.Struct({ pack: Schema.optional(Schema.Unknown) });

/**
 * Reads the pack entry from a resolved config, giving none when the config has an unexpected shape.
 */
const decodePackConfig = Schema.decodeUnknownOption(PackConfig);

/** Alias of the tagged error constructor so the unreadable-config error class can extend it. */
const taggedError = Schema.TaggedError;

class PackConfigUnreadable extends taggedError<
  PackConfigUnreadable,
  { readonly brand: unique symbol }
>()("PackConfigUnreadable", { file: Schema.String }) {}

/** Tells whether any pack entry of a resolved config, single or listed, runs strict publint. */
const runsStrictPublint = (config: unknown): boolean =>
  pipe(
    decodePackConfig(config),
    Option.flatMap(({ pack }) => Option.fromUndefinedOr(pack)),
    Option.map((pack): readonly unknown[] => Arr.ensure(pack)),
    Option.exists(Arr.some(isStrict)),
  );

/**
 * Reports a config whose pack lacks strict publint, at its pack entry, explaining that
 * publishConfig could point at files never written.
 */
const problemFor = (file: string, source: string): Problem => ({
  file,
  ...Str.indexOf(PACK_KEY)(source).pipe(
    Option.getOrElse(() => START),
    positionOf(source),
  ),
  rule: RULE,
  message:
    "This package is published, so its pack must run publint with `publint: { strict: true }`. Without it, publishConfig can point at files vp pack never writes, and the published package fails to import.",
});

/**
 * Resolves a Vite config and tells whether it runs strict publint, treating a config that cannot
 * load as not strict.
 */
const strictPublintIn = Effect.fn("strictPublintIn")(function* strictPublintIn(configFile: string) {
  const config = yield* Effect.tryPromise({
    try: () => resolvedConfig(configFile),
    catch: () => PackConfigUnreadable.make({ file: configFile }),
  }).pipe(Effect.option);
  return Option.exists(config, runsStrictPublint);
});

/** Finds the problem of one workspace's config, skipping a workspace without a config file. */
const configProblems = Effect.fn("configProblems")(function* configProblems(configFile: string) {
  const files = yield* RepositoryFiles;
  const source = yield* files.readFile(configFile);
  if (Option.isNone(source)) {
    return [];
  }
  const strict = yield* strictPublintIn(configFile);
  if (strict) {
    return [];
  }
  return [problemFor(configFile, source.value)];
});

/** Checks the config next to a manifest only when that manifest is published. */
const problemsIn = Effect.fn("problemsIn")(function* problemsIn(
  root: string,
  manifestName: string,
) {
  const files = yield* RepositoryFiles;
  const source = yield* files.readFile(files.join(root, manifestName));
  const manifest = publishedManifestOf(source);
  if (Option.isNone(manifest)) {
    return [];
  }
  return yield* configProblems(files.join(root, files.dirname(manifestName), CONFIG_FILE));
});

/**
 * Reports every published workspace whose pack does not run strict publint, so broken publishConfig
 * paths are caught before release.
 * @internal
 */
export const checkPackSettings = Effect.fn("checkPackSettings")(function* checkPackSettings(
  root: string,
) {
  const files = yield* RepositoryFiles;
  const manifests = yield* files.matchingFiles(root, [
    `:(glob)**/${PACKAGE_JSON_FILE}`,
    ...EXCLUDED,
  ]);
  const found = yield* Effect.forEach(manifests, (name) => problemsIn(root, name), {
    concurrency: READ_CONCURRENCY,
  });
  return Arr.flatten(found);
});
