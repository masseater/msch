import { PACKAGE_JSON_FILE, PNPM_WORKSPACE_FILE } from "@r_masseater/glossary";
import type { scanText } from "@r_masseater/msch-workspace/scanned-files";
import { isScannedText, listedFiles } from "@r_masseater/msch-workspace/scanned-files";
import { positionOf } from "@r_masseater/msch-workspace/text-position";
import { loadLanguage } from "@r_masseater/msch-workspace/tree-sitter";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Order, String as Str, pipe } from "effect";

import { manifestUses, usesInFile } from "./applied-uses.ts";
import type { AppliedPackage, Use } from "./applied-uses.ts";

type Listed = Parameters<typeof scanText>[0][number];
type Language = Effect.Success<ReturnType<typeof loadLanguage>>;

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.applied-packages.rule */
const RULE: RuleName = "applied-package";

/** @hime5 msch.applied-packages.bash */
const BASH = "bash";

/** @hime5 msch.applied-packages.read-concurrency */
const READ_CONCURRENCY = 64;

/** @hime5 msch.applied-packages.separator */
const SEPARATOR = "/";

const BY_LENGTH = Order.mapInput(Order.Number, (text: string) => text.length);

const problemOf =
  (file: string, source: string) =>
  ({ index, name }: Use): Problem => ({
    file,
    ...positionOf(source)(index),
    rule: RULE,
    message: `msch applies ${name}. Remove this use and let msch apply it.`,
  });

const ownerOf =
  (directories: readonly string[]) =>
  (name: string): string =>
    pipe(
      directories,
      Arr.filter(
        (directory) => directory === "" || Str.startsWith(`${directory}${SEPARATOR}`)(name),
      ),
      Arr.match({ onEmpty: () => "", onNonEmpty: Arr.max(BY_LENGTH) }),
    );

const isScannedSource = (entry: Listed): boolean =>
  isScannedText(entry) &&
  !Str.endsWith(PACKAGE_JSON_FILE)(entry.name) &&
  entry.name !== PNPM_WORKSPACE_FILE;

const manifestProblems = Effect.fn(function* manifestProblems(
  root: string,
  directory: string,
  findUses: (source: string) => readonly Use[],
) {
  const files = yield* RepositoryFiles;
  const file = files.join(root, directory, PACKAGE_JSON_FILE);
  const text = yield* files.readFile(file);
  return pipe(
    text,
    Option.match({
      onNone: (): readonly Problem[] => [],
      onSome: (source) => pipe(findUses(source), Arr.map(problemOf(file, source))),
    }),
  );
});

/** @hime5 msch.applied-packages.scope-type */
export interface Scope {
  readonly root: string;
  readonly applied: readonly AppliedPackage[];
  readonly directories: readonly string[];
  readonly consumers: readonly string[];
}

const problemsIn = (
  uses: Effect.Effect<readonly Use[]>,
  toProblem: (use: Use) => Problem,
): Effect.Effect<readonly Problem[]> => uses.pipe(Effect.map(Arr.map(toProblem)));

const sourceUses = Effect.fn(function* sourceUses({
  root,
  applied,
  directories,
  consumers,
  bash,
}: Scope & { readonly bash: Language }) {
  const files = yield* RepositoryFiles;
  const owner = ownerOf(directories);
  const listed = yield* listedFiles(root);
  const sources = pipe(
    listed,
    Arr.filter((entry) => isScannedSource(entry) && Arr.contains(consumers, owner(entry.name))),
  );
  const usesIn = usesInFile(applied, bash);
  const found = yield* Effect.forEach(
    sources,
    ({ name, file }) =>
      files.readFile(file).pipe(
        Effect.flatMap(
          Option.match({
            onNone: () => Effect.succeed<readonly Problem[]>([]),
            onSome: (source) => problemsIn(usesIn(name, source), problemOf(file, source)),
          }),
        ),
      ),
    { concurrency: READ_CONCURRENCY },
  );
  return Arr.flatten(found);
});

export const appliedUses = Effect.fn(function* appliedUses(scope: Scope) {
  const bash = yield* loadLanguage(BASH);
  const inManifests = yield* Effect.forEach(
    scope.consumers,
    (directory) => manifestProblems(scope.root, directory, manifestUses(scope.applied, bash)),
    { concurrency: 1 },
  );
  const inSources = yield* sourceUses({ ...scope, bash });
  return [...Arr.flatten(inManifests), ...inSources];
});
