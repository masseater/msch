import { JSON_EXTENSION, PNPM_WORKSPACE_FILE, TSCONFIG_FILE } from "@r_masseater/glossary";
import { existsAt, isIgnored } from "@r_masseater/msch-workspace/path-existence";
import { positionOf } from "@r_masseater/msch-workspace/text-position";
import { unmatchedWorkspacePatterns } from "@r_masseater/msch-workspace/workspace";
import { baseName } from "@r_masseater/quinvaro";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Order, String as Str, pipe } from "effect";

import { isCargoManifest, mentionsIn } from "./config-mentions.ts";
import { indexOfText } from "./path-mention.ts";
import type { PathMention } from "./path-mention.ts";

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.config-paths.rule */
const RULE: RuleName = "config-path";

/** @hime5 msch.config-paths.outside */
const OUTSIDE = "..";

/** @hime5 msch.config-paths.read-concurrency */
const READ_CONCURRENCY = 8;

/** @internal */
export const isTsconfig = (file: string): boolean => {
  const base = baseName(file);
  if (base === TSCONFIG_FILE) {
    return true;
  }
  if (!Str.startsWith("tsconfig.")(base) || !Str.endsWith(JSON_EXTENSION)(base)) {
    return false;
  }
  const middle = Str.slice("tsconfig.".length, -JSON_EXTENSION.length)(base);
  return Str.isNonEmpty(middle) && !Str.includes(".")(middle);
};

const isMissing = Effect.fn(function* isMissing(root: string, file: string, mention: PathMention) {
  const files = yield* RepositoryFiles;
  const relatives = pipe(
    mention.candidates,
    Arr.map((candidate) => files.relative(root, files.resolve(files.dirname(file), candidate))),
    Arr.filter((relative) => !Str.startsWith(OUTSIDE)(relative)),
  );
  if (!Arr.isReadonlyArrayNonEmpty(relatives)) {
    return false;
  }
  const present = yield* Effect.forEach(relatives, (relative) => existsAt(root, relative), {
    concurrency: READ_CONCURRENCY,
  });
  if (pipe(present, Arr.some(Boolean))) {
    return false;
  }
  const ignored = yield* Effect.forEach(relatives, (relative) => isIgnored(root, relative), {
    concurrency: READ_CONCURRENCY,
  });
  return !pipe(ignored, Arr.some(Boolean));
});

const byIndex = Order.mapInput(Order.Number, ({ index }: PathMention) => index);

const problemOf =
  (file: string, source: string) =>
  (mention: PathMention): Problem => ({
    file,
    ...positionOf(source)(mention.index),
    rule: RULE,
    message: `${mention.field} names ${mention.text}, which does not exist in this repository. Point it at a path that exists or remove the entry.`,
  });

const problemsIn = Effect.fn(function* problemsIn(root: string, name: string) {
  const files = yield* RepositoryFiles;
  const file = files.join(root, name);
  const source = yield* files.readFile(file);
  if (Option.isNone(source)) {
    return [];
  }
  const mentions = yield* mentionsIn(file, source.value);
  const missing = yield* Effect.filter(mentions, (mention) => isMissing(root, file, mention), {
    concurrency: READ_CONCURRENCY,
  });
  return pipe(Arr.sort(missing, byIndex), Arr.map(problemOf(file, source.value)));
});

const unmatchedPatterns = Effect.fn(function* unmatchedPatterns(root: string) {
  const files = yield* RepositoryFiles;
  const file = files.join(root, PNPM_WORKSPACE_FILE);
  const source = yield* files.readFile(file);
  if (Option.isNone(source)) {
    return [];
  }
  const patterns = yield* unmatchedWorkspacePatterns(root);
  return pipe(
    patterns,
    Arr.map((pattern): Problem => ({
      file,
      ...positionOf(source.value)(indexOfText(source.value)(pattern)),
      rule: RULE,
      message: `packages lists ${pattern}, which matches no workspace package. Point it at directories that have a package.json or remove the entry.`,
    })),
  );
});

/** @internal */
export const checkConfigPaths = Effect.fn(function* checkConfigPaths(root: string) {
  const files = yield* RepositoryFiles;
  const owned = yield* files.ownedFiles(root);
  const configs = pipe(
    owned,
    Arr.filter((name) => isCargoManifest(name) || isTsconfig(name)),
  );
  const [found, patterns] = yield* Effect.all(
    [
      Effect.forEach(configs, (name) => problemsIn(root, name), { concurrency: READ_CONCURRENCY }),
      unmatchedPatterns(root),
    ],
    { concurrency: "unbounded" },
  );
  return [...Arr.flatten(found), ...patterns];
});
