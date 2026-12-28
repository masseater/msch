import { PACKAGE_JSON_FILE, VITE_CONFIG_FILE } from "@r_masseater/glossary";
import { publishedManifestOf } from "@r_masseater/msch-workspace/package";
import { positionOf } from "@r_masseater/msch-workspace/text-position";
import { viteConfigOf } from "@r_masseater/msch-workspace/vite-config";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Schema, String as Str, pipe } from "effect";

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.pack-settings.rule */
const RULE: RuleName = "pack-publint";

/** @hime5 msch.pack-settings.pack-key */
const PACK_KEY = "pack:";

/** @hime5 msch.pack-settings.start */
const START = 0;

/** @hime5 msch.pack-settings.read-concurrency */
const READ_CONCURRENCY = 16;

/** @hime5 msch.pack-settings.excluded */
const EXCLUDED: readonly string[] = [
  ":(exclude,attr:linguist-vendored)",
  ":(exclude,attr:linguist-generated)",
];

/** @hime5 msch.pack-settings.strict-pack */
const StrictPack = Schema.Struct({ publint: Schema.Struct({ strict: Schema.Literal(true) }) });

const isStrict = Schema.is(StrictPack);

/** @hime5 msch.pack-settings.pack-config */
const PackConfig = Schema.Struct({ pack: Schema.optional(Schema.Unknown) });

const decodePackConfig = Schema.decodeUnknownOption(PackConfig);

const runsStrictPublint = (config: unknown): boolean =>
  pipe(
    decodePackConfig(config),
    Option.flatMap(({ pack }) => Option.fromUndefinedOr(pack)),
    Option.map((pack): readonly unknown[] => Arr.ensure(pack)),
    Option.exists(Arr.some(isStrict)),
  );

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

const strictPublintIn = Effect.fn(function* strictPublintIn(configFile: string) {
  const config = yield* viteConfigOf(configFile).pipe(Effect.option);
  return Option.exists(config, runsStrictPublint);
});

const configProblems = Effect.fn(function* configProblems(configFile: string) {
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

const problemsIn = Effect.fn(function* problemsIn(root: string, manifestName: string) {
  const files = yield* RepositoryFiles;
  const source = yield* files.readFile(files.join(root, manifestName));
  const manifest = publishedManifestOf(source);
  if (Option.isNone(manifest)) {
    return [];
  }
  return yield* configProblems(files.join(root, files.dirname(manifestName), VITE_CONFIG_FILE));
});

/** @internal */
export const checkPackSettings = Effect.fn(function* checkPackSettings(root: string) {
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
