import { matcher } from "@r_masseater/path-kit";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Predicate, String as Str, pipe } from "effect";

import { problemAtIndex } from "#/shared/lib/text-position.ts";

import { listOf, sectionOf } from "./config-sections.ts";
import type { FinalConfig } from "./config-sections.ts";
import { BUILT_ALLOWANCES } from "./repository-text.ts";

/** @hime5 msch.unused-proper-nouns.rule Name under which a textlint allowlist entry that no checked file mentions is reported. */
const RULE: RuleName = "unused-proper-noun";

/** @hime5 msch.unused-proper-nouns.markdown-glob Glob of the Markdown files textlint checks unless its ignores leave them out. */
const MARKDOWN = "**/*.md";

/** @hime5 msch.unused-proper-nouns.start Offset reported when the noun cannot be found in the config source, so the finding points at its top. */
const START = 0;

/** @hime5 msch.unused-proper-nouns.read-concurrency How many checked files are read at once while searching them for the allowed nouns. */
const READ_CONCURRENCY = 16;

export interface ConfigFile {
  readonly root: string;
  readonly file: string;
  readonly source: string;
  readonly config: FinalConfig;
}

const properNounsOf = (textlint: unknown): readonly string[] => {
  const filters = sectionOf(sectionOf(textlint)["filters"]);
  const allowlist = sectionOf(filters["allowlist"]);
  return pipe(
    listOf(allowlist["allow"]),
    Arr.filter(Predicate.isString),
    Arr.filter((entry) => !Arr.contains(BUILT_ALLOWANCES, entry)),
  );
};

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

/** @internal */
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
