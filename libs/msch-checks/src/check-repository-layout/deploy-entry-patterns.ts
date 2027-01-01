import { positionOf } from "@r_masseater/msch-workspace/text-position";
import {
  childrenOf,
  deployEntries,
  isPropertyNamed,
  stringsIn,
} from "@r_masseater/msch-workspace/workspace";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";
import { braceExpand } from "minimatch";
import { parse } from "vite-plus";

import { isViteConfig } from "./config-names.ts";

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.deploy-entry-patterns.rule */
const RULE: RuleName = "deploy-entry-pattern";

/** @hime5 msch.deploy-entry-patterns.keys */
const KEYS = ["files"];

/** @hime5 msch.deploy-entry-patterns.negated */
const NEGATED = "!";

/** @hime5 msch.deploy-entry-patterns.read-concurrency */
const READ_CONCURRENCY = 8;

/** @hime5 msch.deploy-entry-patterns.message */
const MESSAGE =
  "selects deploy entries by their name or location. A deploy entry is the file that an Alchemy resource names in main, and its name and place change with the code. Remove the pattern: msch reads every main from the Alchemy stacks and hands it to fallow and to the lint settings by itself.";

/** @hime5 msch.deploy-entry-patterns.pattern */
interface Pattern {
  readonly text: string;
  readonly start: number;
}

const isPatternList = isPropertyNamed(KEYS);

const patternsIn = (node: unknown): readonly Pattern[] => {
  if (isPatternList(node)) {
    return stringsIn(node["value"]);
  }
  return pipe(childrenOf(node), Arr.flatMap(patternsIn));
};

const expanded = (pattern: string): readonly string[] => braceExpand(pattern);

/** @hime5 msch.deploy-entry-patterns.selection */
interface Selection {
  readonly root: string;
  readonly base: string;
  readonly entries: readonly string[];
}

const selectsOnlyDeployEntries = Effect.fn(function* selectsOnlyDeployEntries(
  { root, base, entries }: Selection,
  pattern: Pattern,
) {
  const files = yield* RepositoryFiles;
  const pathspecs = pipe(
    expanded(pattern.text),
    Arr.map((spec) => `:(glob)${files.join(base, spec)}`),
  );
  const matched = yield* files.matchingFiles(root, pathspecs);
  const selects =
    Arr.isReadonlyArrayNonEmpty(matched) &&
    pipe(
      matched,
      Arr.every((file) => Arr.contains(entries, file)),
    );
  return Option.liftPredicate(pattern, () => selects);
});

/** @hime5 msch.deploy-entry-patterns.config-request */
interface ConfigRequest {
  readonly root: string;
  readonly file: string;
  readonly entries: readonly string[];
}

const patternsOf = Effect.fn(function* patternsOf(file: string, text: string) {
  const parsed = yield* Effect.promise(() => parse(`${file}.ts`, text, { lang: "ts" }));
  return pipe(
    patternsIn(parsed.program),
    Arr.filter(({ text: pattern }) => !Str.startsWith(NEGATED)(pattern)),
  );
});

const problemsIn = Effect.fn(function* problemsIn(request: ConfigRequest) {
  const { root, file, entries } = request;
  const files = yield* RepositoryFiles;
  const path = files.join(root, file);
  const text = yield* files.readFile(path);
  if (Option.isNone(text)) {
    return [];
  }
  const patterns = yield* patternsOf(file, text.value);
  const selection = { root, base: files.dirname(file), entries };
  const flagged = yield* Effect.forEach(
    patterns,
    (pattern) => selectsOnlyDeployEntries(selection, pattern),
    {
      concurrency: 1,
    },
  );
  return pipe(
    Arr.getSomes(flagged),
    Arr.map(({ text: pattern, start }): Problem => ({
      file: path,
      ...positionOf(text.value)(start),
      rule: RULE,
      message: `${pattern} ${MESSAGE}`,
    })),
  );
});

/** @internal */
export const checkDeployEntryPatterns = Effect.fn(function* checkDeployEntryPatterns(root: string) {
  const files = yield* RepositoryFiles;
  const entries = yield* deployEntries(root);
  if (!Arr.isReadonlyArrayNonEmpty(entries)) {
    return [];
  }
  const listed = yield* files.listedFiles(root);
  const found = yield* Effect.forEach(
    pipe(listed, Arr.filter(isViteConfig)),
    (file) => problemsIn({ root, file, entries }),
    { concurrency: READ_CONCURRENCY },
  );
  return Arr.flatten(found);
});
