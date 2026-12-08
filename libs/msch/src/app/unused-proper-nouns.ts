import { matcher } from "@r_masseater/path-kit";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Predicate, String as Str, pipe } from "effect";

import { problemAtIndex } from "#/shared/lib/text-position.ts";

import { listOf, sectionOf } from "./config-sections.ts";
import type { FinalConfig } from "./config-sections.ts";
import { BUILT_ALLOWANCES } from "./repository-text.ts";

/**
 * Name under which a textlint allowlist entry that no checked file mentions is reported.
 * @hime5 msch.unused-proper-nouns.rule
 */
const RULE: RuleName = "unused-proper-noun";

/**
 * Glob of the Markdown files textlint checks unless its ignores leave them out.
 * @hime5 msch.unused-proper-nouns.markdown-glob
 */
const MARKDOWN = "**/*.md";

/**
 * Offset reported when the noun cannot be found in the config source, so the finding points at its
 * top.
 * @hime5 msch.unused-proper-nouns.start
 */
const START = 0;

/**
 * How many checked files are read at once while searching them for the allowed nouns.
 * @hime5 msch.unused-proper-nouns.read-concurrency
 */
const READ_CONCURRENCY = 16;

/**
 * A repository's root config file together with its text and the configuration it built, as the
 * check reads it.
 */
export interface ConfigFile {
  readonly root: string;
  readonly file: string;
  readonly source: string;
  readonly config: FinalConfig;
}

/**
 * Lists the proper nouns a repository added to the textlint allowlist, leaving out the patterns
 * msch itself allows.
 */
const properNounsOf = (textlint: unknown): readonly string[] => {
  const filters = sectionOf(sectionOf(textlint)["filters"]);
  const allowlist = sectionOf(filters["allowlist"]);
  return pipe(
    listOf(allowlist["allow"]),
    Arr.filter(Predicate.isString),
    Arr.filter((entry) => !Arr.contains(BUILT_ALLOWANCES, entry)),
  );
};

/**
 * Picks the tracked files textlint reads: Markdown outside its ignores, plus the files of each
 * extra source.
 */
const checkedFiles = (textlint: unknown, listed: readonly string[]): readonly string[] => {
  const section = sectionOf(textlint);
  const ignored = matcher(pipe(listOf(section["ignores"]), Arr.filter(Predicate.isString)));
  const markdown = matcher([MARKDOWN]);
  const sources = matcher(
    pipe(
      listOf(section["sources"]),
      Arr.flatMap((source) => listOf(sectionOf(source)["files"])),
      Arr.filter(Predicate.isString),
    ),
  );
  return pipe(
    listed,
    Arr.filter((name) => (markdown(name) && !ignored(name)) || sources(name)),
  );
};

/**
 * Reports every allowed proper noun that appears in none of the checked files, so stale allowlist
 * entries get removed.
 * @internal
 */
export const unusedProperNouns = Effect.fn("unusedProperNouns")(function* unusedProperNouns({
  root,
  file,
  source,
  config,
}: ConfigFile) {
  const nouns = properNounsOf(config.textlint);
  if (Arr.isReadonlyArrayEmpty(nouns)) {
    return [];
  }
  const files = yield* RepositoryFiles;
  const listed = yield* files.listedFiles(root);
  const texts = yield* Effect.forEach(
    checkedFiles(config.textlint, listed),
    (name) => files.readFile(files.join(root, name)),
    { concurrency: READ_CONCURRENCY },
  );
  const found = Arr.getSomes(texts);
  const at = problemAtIndex(RULE)(file, source);
  return pipe(
    nouns,
    Arr.filter((noun) => !pipe(found, Arr.some(Str.includes(noun)))),
    Arr.map((noun): Problem =>
      at(
        pipe(
          source,
          Str.indexOf(`"${noun}"`),
          Option.getOrElse(() => START),
        ),
        `The proper noun "${noun}" is in textlint.properNouns, but no text the Japanese checks read contains it, so it lets nothing through. Remove it.`,
      ),
    ),
  );
});
