import { resolvedViteConfig as resolvedConfig } from "@r_masseater/masseater-utils/vite-config";
import { Array as Arr, Effect, Option, Record as Rec, Schema, String as Str, pipe } from "effect";

import type { Problem, RuleName } from "#/shared/lib/problem.ts";
import { RepositoryFiles } from "#/shared/lib/repository-files.ts";
import { repositoryOrigin } from "#/shared/lib/repository-origin.ts";
import { positionOf } from "#/shared/lib/text-position.ts";

const ENTRY_RULE: RuleName = "unlocked-skill";
const VISIBLE_RULE: RuleName = "skill-source-visible";
const CONFIG_FILE = "vite.config.ts";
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
    try: () => resolvedConfig(file),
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

/** @internal */
export const checkSkillEntry = Effect.fn("checkSkillEntry")(function* checkSkillEntry(
  root: string,
) {
  const declared = yield* declaredSkills(root);
  if (Option.isNone(declared)) {
    return [];
  }
  const origin = yield* repositoryOrigin(root);
  const entries = pipe(
    origin,
    Option.map(({ owner }) => entryProblems(owner, declared.value)),
    Option.getOrElse((): readonly Problem[] => []),
  );
  return [...entries, ...visibleProblems(declared.value)];
});
