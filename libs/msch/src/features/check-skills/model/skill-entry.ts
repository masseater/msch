import { resolvedViteConfig as resolvedConfig } from "@r_masseater/node-repo/vite-config";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Record as Rec, Schema, String as Str, pipe } from "effect";

import { repositoryOrigin } from "#/shared/lib/repository-origin.ts";
import { positionOf } from "#/shared/lib/text-position.ts";

/**
 * Rule reported when a skills source owned by the same account is picked by name instead of taking
 * every skill.
 * @hime5 msch.skill-entry.entry-rule
 */
const ENTRY_RULE: RuleName = "unlocked-skill";

/**
 * Rule reported when a skills source is declared in a form the Renovate preset cannot read and
 * update.
 * @hime5 msch.skill-entry.visible-rule
 */
const VISIBLE_RULE: RuleName = "skill-source-visible";

/**
 * Root config file where a repository declares the skill sources it installs.
 * @hime5 msch.skill-entry.config-file
 */
const CONFIG_FILE = "vite.config.ts";

/**
 * Character between the owner and the repository in a skills source name.
 * @hime5 msch.skill-entry.source-separator
 */
const SOURCE_SEPARATOR = "/";

/**
 * Offset a problem points at when its anchor text is not found in the config.
 * @hime5 msch.skill-entry.start
 */
const START = 0;

/**
 * Prefix of a skills source that lives inside the repository, which Renovate does not need to read.
 * @hime5 msch.skill-entry.local-prefix
 */
const LOCAL_PREFIX = "./";

/**
 * Characters escaped so a repository name can be matched literally inside a regular expression.
 * @hime5 msch.skill-entry.regex-special
 */
const REGEX_SPECIAL = /[.*+?^${}()|[\]\\/]/gu;

/**
 * Shape of one skills source in the config: the pinned commit and either every skill or a list of
 * names.
 */
const Source = Schema.Struct({
  commit: Schema.optional(Schema.String),
  skills: Schema.Union([Schema.Literal("all"), Schema.Array(Schema.String)]),
});

/** Shape of the part of the resolved Vite config that lists skill sources. */
const SkillsConfig = Schema.Struct({
  skills: Schema.Record(Schema.String, Source),
});

/**
 * Reads the skill sources out of a resolved config, giving nothing when they are missing or
 * malformed.
 */
const decodeSkills = Schema.decodeUnknownOption(SkillsConfig);

/** Local alias of the Schema tagged-error constructor, so the error class below can be declared. */
const taggedError = Schema.TaggedError;

class SkillsConfigUnreadable extends taggedError<
  SkillsConfigUnreadable,
  { readonly brand: unique symbol }
>()("SkillsConfigUnreadable", { file: Schema.String }) {}

/** Skill sources keyed by repository, as read from the config. */
type Sources = Readonly<Record<string, typeof Source.Type>>;

/**
 * The config file, its text and the skill sources read from it, which the checks report against.
 */
interface Declared {
  readonly file: string;
  readonly text: string;
  readonly sources: Sources;
}

/**
 * Builds a finding of a rule positioned at the first place the given anchor appears in the config
 * text.
 */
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

/**
 * Reads and decodes the skill sources from the repository's Vite config, giving nothing when there
 * is no config or no sources.
 */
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

/** Takes the account that owns a skills source from its owner/repository name. */
const ownerOfSource = (source: string): string =>
  pipe(Str.split(SOURCE_SEPARATOR)(source), Arr.headNonEmpty);

/**
 * Reports every source owned by the repository's own account that selects skills by name rather
 * than taking all of them.
 */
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

/**
 * Matches a source written with its commit first as a string literal, the form the Renovate preset
 * can update.
 */
const literalPattern = (repository: string, commit: string): RegExp =>
  new RegExp(
    `"${Str.replaceAll(REGEX_SPECIAL, String.raw`\$&`)(repository)}": \\{\\s*commit: "${commit}"`,
    "u",
  );

/**
 * Reports remote sources whose declaration Renovate cannot read because the commit is not written
 * first as a literal.
 */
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

/**
 * Checks the skill sources in the root config both for picking own skills by name and for forms
 * Renovate cannot update.
 * @internal
 */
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
