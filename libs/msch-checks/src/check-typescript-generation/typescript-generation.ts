import { parse } from "@pnpm/deps.path";
import { PNPM_LOCK_FILE } from "@r_masseater/msch-vocabulary";
import { lockedGraph } from "@r_masseater/pnpm-files/pnpm";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";
import semver from "semver";

type LockedNode = Option.Option.Value<Effect.Success<ReturnType<typeof lockedGraph>>>[number];

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.typescript-generation.rule */
const RULE: RuleName = "legacy-typescript";

/** @hime5 msch.typescript-generation.compiler */
const COMPILER = "typescript";

/** @hime5 msch.typescript-generation.current-major */
const CURRENT_MAJOR = 7;

/** @hime5 msch.typescript-generation.legacy-package-prefix */
const LEGACY_COMPILER_PREFIX = "@typescript/typescript";

/** @hime5 msch.typescript-generation.file-start */
const FILE_START = 1;

/** @hime5 msch.typescript-generation.legacy */
interface Legacy {
  readonly id: string;
  readonly name: string;
}

const isDigit = (character: string): boolean => character >= "0" && character <= "9";

const isLegacyCompilerPackage = (name: string): boolean => {
  if (!Str.startsWith(LEGACY_COMPILER_PREFIX)(name)) {
    return false;
  }
  const suffix = Str.slice(LEGACY_COMPILER_PREFIX.length)(name);
  return Str.isNonEmpty(suffix) && pipe(Str.split("")(suffix), Arr.every(isDigit));
};

const legacyOf = (id: string): Option.Option<Legacy> => {
  const { name, version } = parse(id);
  const isOldCompiler =
    name === COMPILER &&
    pipe(
      Option.fromNullishOr(version),
      Option.flatMap((found) => Option.fromNullishOr(semver.coerce(found))),
      Option.exists((found) => found.major < CURRENT_MAJOR),
    );
  return pipe(
    Option.fromNullishOr(name),
    Option.filter((found) => isOldCompiler || isLegacyCompilerPackage(found)),
    Option.map((found) => ({ id, name: found })),
  );
};

const dependentsOf =
  (nodes: readonly LockedNode[]) =>
  (id: string): readonly string[] =>
    pipe(
      nodes,
      Arr.filter(({ dependencies }) => Arr.contains(dependencies, id)),
      Arr.map((node) => `\`${node.id}\``),
    );

const lineOf =
  (source: string) =>
  (id: string): number =>
    pipe(
      Str.split(source, "\n"),
      Arr.findFirstIndex(
        (line) => Str.replaceAll('"', "")(Str.replaceAll("'", "")(Str.trim(line))) === `${id}:`,
      ),
      Option.match({ onNone: () => FILE_START, onSome: (index) => index + FILE_START }),
    );

const messageOf = (legacy: Legacy, dependents: readonly string[]): string =>
  `\`${legacy.id}\` is installed, pulled in by ${Arr.join(dependents, ", ")}. Only TypeScript ${String(CURRENT_MAJOR)} or newer is used: remove the dependency that needs the old compiler, move it to the TypeScript ${String(CURRENT_MAJOR)} API, or bundle or port it. Do not install an old compiler beside TypeScript ${String(CURRENT_MAJOR)}.`;

/** @internal */
export const checkTypescriptGeneration = Effect.fn(function* checkTypescriptGeneration(
  root: string,
) {
  const files = yield* RepositoryFiles;
  const file = files.join(root, PNPM_LOCK_FILE);
  const nodes = yield* lockedGraph(root).pipe(Effect.orElseSucceed(() => Option.none()));
  const read = yield* files.readFile(file);
  const source = Option.getOrElse(read, () => "");
  return pipe(
    Option.getOrElse(nodes, (): readonly LockedNode[] => []),
    Arr.flatMap(({ id }) => Option.toArray(legacyOf(id))),
    Arr.map((legacy): Problem => ({
      file,
      line: lineOf(source)(legacy.id),
      column: FILE_START,
      rule: RULE,
      message: messageOf(legacy, dependentsOf(Option.getOrElse(nodes, () => []))(legacy.id)),
    })),
  );
});
