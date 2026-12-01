import { Array as Arr, Effect, Option, Record as Rec, Schema, String as Str, pipe } from "effect";
import { resolveConfigFromFile } from "vite-plus";

import { installedManifest } from "#/entities/package/index.ts";
import type { Problem, RuleName } from "#/shared/lib/problem.ts";
import { RepositoryFiles } from "#/shared/lib/repository-files.ts";
import { originOf, repositoryOrigin, slugOf } from "#/shared/lib/repository-origin.ts";
import { positionOf } from "#/shared/lib/text-position.ts";

const ENTRY_RULE: RuleName = "unlocked-skill";
const VISIBLE_RULE: RuleName = "skill-source-visible";
const CONFIG_FILE = "vite.config.ts";
const RENOVATE_FILE = "renovate.json";
const ADOPTER = "@r_masseater/vite-plus-adopt";
const SOURCE_SEPARATOR = "/";
const START = 0;
const LOCAL_PREFIX = "./";
const REGEX_SPECIAL = /[.*+?^${}()|[\]\\/]/gu;

const Source = Schema.Struct({
  commit: Schema.optional(Schema.String),
  skills: Schema.Union([Schema.Literal("all"), Schema.Array(Schema.String)]),
});
const SkillsConfig = Schema.Struct({
  skills: Schema.Record(Schema.String, Source),
});
const decodeSkills = Schema.decodeUnknownOption(SkillsConfig);

const taggedError = Schema.TaggedError;

class SkillsConfigUnreadable extends taggedError<
  SkillsConfigUnreadable,
  { readonly brand: unique symbol }
>()("SkillsConfigUnreadable", { file: Schema.String }) {}

type Sources = Readonly<Record<string, typeof Source.Type>>;

interface Declared {
  readonly file: string;
  readonly text: string;
  readonly sources: Sources;
}

const problemAt =
  (rule: RuleName, file: string, text: string) =>
  (anchor: string, message: string): Problem => ({
    file,
    ...positionOf(text)(
      pipe(
        Str.indexOf(anchor)(text),
        Option.getOrElse(() => START),
      ),
    ),
    rule,
    message,
  });

const declaredSkills = Effect.fn("declaredSkills")(function* declaredSkills(root: string) {
  const files = yield* RepositoryFiles;
  const file = files.join(root, CONFIG_FILE);
  const text = yield* files.readFile(file);
  if (Option.isNone(text)) {
    return Option.none<Declared>();
  }
  const config = yield* Effect.tryPromise({
    try: () => resolveConfigFromFile(file),
    catch: () => SkillsConfigUnreadable.make({ file }),
  }).pipe(Effect.option);
  return pipe(
    config,
    Option.flatMap(decodeSkills),
    Option.map(({ skills }): Declared => ({ file, text: text.value, sources: skills })),
  );
});

const ownerOfSource = (source: string): string =>
  pipe(Str.split(SOURCE_SEPARATOR)(source), Arr.headNonEmpty);

const entryProblems = (owner: string, { file, text, sources }: Declared): readonly Problem[] => {
  const at = problemAt(ENTRY_RULE, file, text);
  return pipe(
    Rec.toEntries(sources),
    Arr.filter(([source, { skills }]) => ownerOfSource(source) === owner && skills !== "all"),
    Arr.map(([source]) =>
      at(
        `"${source}"`,
        `picks skills from ${source} by name. ${owner} owns both repositories, so write skills: "all" and every repository gets each new skill with the next digest update.`,
      ),
    ),
  );
};

const literalPattern = (repository: string, commit: string): RegExp =>
  new RegExp(
    `"${Str.replaceAll(REGEX_SPECIAL, String.raw`\$&`)(repository)}": \\{\\s*commit: "${commit}"`,
    "u",
  );

const visibleProblems = ({ file, text, sources }: Declared): readonly Problem[] =>
  pipe(
    Rec.toEntries(sources),
    Arr.filter(([repository]) => !Str.startsWith(LOCAL_PREFIX)(repository)),
    Arr.filter(([repository, { commit }]) => !literalPattern(repository, commit ?? "").test(text)),
    Arr.map(([repository]) =>
      problemAt(
        VISIBLE_RULE,
        file,
        text,
      )(
        repository,
        `declares ${repository} in a form the Renovate preset cannot read. Write "${repository}": { commit: "<sha>", ... } with commit first and as a string literal.`,
      ),
    ),
  );

const RepositoryField = Schema.Struct({ url: Schema.String, directory: Schema.String });
const decodeRepository = Schema.decodeUnknownOption(RepositoryField);

const adopterPreset = Effect.fn("adopterPreset")(function* adopterPreset() {
  const manifest = yield* installedManifest(ADOPTER, import.meta.url);
  return pipe(
    manifest,
    Option.flatMap(({ repository }) => decodeRepository(repository)),
    Option.flatMap(({ url, directory }) =>
      pipe(
        originOf(url),
        Option.map((origin) => `github>${slugOf(origin)}//${directory}/renovate`),
      ),
    ),
  );
});

const presetProblems = Effect.fn("presetProblems")(function* presetProblems(
  root: string,
  preset: string,
) {
  const files = yield* RepositoryFiles;
  const file = files.join(root, RENOVATE_FILE);
  const text = yield* files.readFile(file);
  const extended = pipe(text, Option.exists(Str.includes(`"${preset}"`)));
  if (extended) {
    return [];
  }
  return [
    problemAt(
      VISIBLE_RULE,
      file,
      Option.getOrElse(text, () => ""),
    )(
      "extends",
      `does not extend ${preset}, so Renovate never updates the commits in the skills section of ${CONFIG_FILE}.`,
    ),
  ];
});

/** @internal */
export const checkSkillEntry = Effect.fn("checkSkillEntry")(function* checkSkillEntry(
  root: string,
) {
  const declared = yield* declaredSkills(root);
  if (Option.isNone(declared)) {
    return [];
  }
  const preset = yield* adopterPreset();
  const unextended = yield* Effect.forEach(
    Option.toArray(preset),
    (found) => presetProblems(root, found),
    { concurrency: 1 },
  );
  const origin = yield* repositoryOrigin(root);
  const entries = pipe(
    origin,
    Option.map(({ owner }) => entryProblems(owner, declared.value)),
    Option.getOrElse((): readonly Problem[] => []),
  );
  return [...entries, ...visibleProblems(declared.value), ...Arr.flatten(unextended)];
});
