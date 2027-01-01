import { listOf, sectionOf } from "@r_masseater/msch-workspace/merge-value";
import { problemAtIndex } from "@r_masseater/msch-workspace/text-position";
import { matcher } from "@r_masseater/quinvaro/glob";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Predicate, String as Str, pipe } from "effect";

import type { FinalConfig } from "#/config-weakenings/index.ts";
import { BUILT_ALLOWANCES } from "#/repository-text/index.ts";

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.unused-proper-nouns.rule */
const RULE: RuleName = "unused-proper-noun";

/** @hime5 msch.unused-proper-nouns.markdown-glob */
const MARKDOWN = "**/*.md";

/** @hime5 msch.unused-proper-nouns.start */
const START = 0;

/** @hime5 msch.unused-proper-nouns.read-concurrency */
const READ_CONCURRENCY = 16;

/** @hime5 msch.unused-proper-nouns.config-file */
export interface ConfigFile {
  readonly root: string;
  readonly file: string;
  readonly source: string;
  readonly config: Pick<FinalConfig, "textlint">;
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
export const unusedProperNouns = Effect.fn(function* unusedProperNouns({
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
        `The proper noun "${noun}" is in textlint.filters.allowlist.allow, but no text the Japanese checks read contains it, so it lets nothing through. Remove it.`,
      ),
    ),
  );
});
