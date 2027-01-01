import { VITE_CONFIG_FILE } from "@r_masseater/glossary";
import { repositoryOrigin } from "@r_masseater/msch-workspace/repository-origin";
import { positionOf } from "@r_masseater/msch-workspace/text-position";
import { viteConfigOf } from "@r_masseater/msch-workspace/vite-config";
import { decodeKey, keyName } from "@r_masseater/msch-workspace/workspace";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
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
import { parse } from "rolldown/utils";

import { defaultSkills } from "./default-skills.ts";

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.skill-entry.entry-rule */
const ENTRY_RULE: RuleName = "unlocked-skill";

/** @hime5 msch.skill-entry.visible-rule */
const VISIBLE_RULE: RuleName = "skill-source-visible";

/** @hime5 msch.skill-entry.source-separator */
const SOURCE_SEPARATOR = "/";

/** @hime5 msch.skill-entry.start */
const START = 0;

/** @hime5 msch.skill-entry.local-prefix */
const LOCAL_PREFIX = "./";

/** @hime5 msch.skill-entry.commit-key */
const COMMIT_KEY = "commit";

/** @hime5 msch.skill-entry.source */
const Source = Schema.Struct({
  commit: Schema.optional(Schema.String),
  skills: Schema.Union([Schema.Literal("all"), Schema.Array(Schema.String)]),
});

/** @hime5 msch.skill-entry.skills-config */
const SkillsConfig = Schema.Struct({
  skills: Schema.Record(Schema.String, Source),
});

const decodeSkills = Schema.decodeUnknownOption(SkillsConfig);

type Sources = Readonly<Record<string, typeof Source.Type>>;

/** @hime5 msch.skill-entry.declared */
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

const declaredSkills = Effect.fn(function* declaredSkills(root: string) {
  const files = yield* RepositoryFiles;
  const file = files.join(root, VITE_CONFIG_FILE);
  const text = yield* files.readFile(file);
  if (Option.isNone(text)) {
    return Option.none<Declared>();
  }
  const config = yield* viteConfigOf(file).pipe(Effect.option);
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

const propertyKeyName = (node: unknown): Option.Option<string> =>
  Option.map(decodeKey(node), keyName);

const isCommitProperty = (prop: unknown, commit: string): boolean =>
  Predicate.isReadonlyObject(prop) &&
  prop["type"] === "Property" &&
  Option.contains(propertyKeyName(prop["key"]), COMMIT_KEY) &&
  Predicate.isReadonlyObject(prop["value"]) &&
  prop["value"]["type"] === "Literal" &&
  prop["value"]["value"] === commit;

const isVisibleEntryProperty = (
  node: Readonly<Record<string, unknown>>,
  repository: string,
  commit: string,
): boolean =>
  node["type"] === "Property" &&
  Option.contains(propertyKeyName(node["key"]), repository) &&
  Predicate.isReadonlyObject(node["value"]) &&
  node["value"]["type"] === "ObjectExpression" &&
  Arr.isArray(node["value"]["properties"]) &&
  isCommitProperty(node["value"]["properties"][START], commit);

const hasVisibleEntry = (node: unknown, repository: string, commit: string): boolean => {
  if (Arr.isArray(node)) {
    return pipe(
      node,
      Arr.some((item) => hasVisibleEntry(item, repository, commit)),
    );
  }
  if (!Predicate.isReadonlyObject(node)) {
    return false;
  }
  if (isVisibleEntryProperty(node, repository, commit)) {
    return true;
  }
  return pipe(
    Rec.values(node),
    Arr.some((value) => hasVisibleEntry(value, repository, commit)),
  );
};

/** @hime5 msch.skill-entry.default-sources */
const DEFAULT_SOURCES: Sources = defaultSkills();

const isDefault = (repository: string, { commit }: Sources[string]): boolean =>
  Option.exists(Rec.get(DEFAULT_SOURCES, repository), (source) => source.commit === commit);

const visibleProblems = Effect.fn(function* visibleProblems({ file, text, sources }: Declared) {
  const parsed = yield* Effect.promise(() => parse(file, text, { lang: "ts" }));
  return pipe(
    Rec.toEntries(sources),
    Arr.filter(
      ([repository, source]) =>
        !Str.startsWith(LOCAL_PREFIX)(repository) && !isDefault(repository, source),
    ),
    Arr.filter(
      ([repository, { commit }]) => !hasVisibleEntry(parsed.program, repository, commit ?? ""),
    ),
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
});

/** @internal */
export const checkSkillEntry = Effect.fn(function* checkSkillEntry(root: string) {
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
  const visible = yield* visibleProblems(declared.value);
  return [...entries, ...visible];
});
