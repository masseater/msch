import { lockedGraph, parseDependencyPath } from "@r_masseater/node-repo/kestrion/pnpm";
import type { LockedNode } from "@r_masseater/node-repo/kestrion/pnpm";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";
import semver from "semver";

/**
 * Rule name under which an installed old TypeScript is reported.
 * @hime5 msch.typescript-generation.rule
 */
const RULE: RuleName = "legacy-typescript";

/**
 * Lockfile the installed packages are read from.
 * @hime5 msch.typescript-generation.lockfile
 */
const LOCKFILE = "pnpm-lock.yaml";

/**
 * Package name of the TypeScript compiler.
 * @hime5 msch.typescript-generation.compiler
 */
const COMPILER = "typescript";

/**
 * Major version of TypeScript the repositories use.
 * @hime5 msch.typescript-generation.current-major
 */
const CURRENT_MAJOR = 7;

/**
 * Name of a package that ships an older TypeScript under another name.
 * @hime5 msch.typescript-generation.legacy-package
 */
const LEGACY_COMPILER_PACKAGE = /^@typescript\/typescript\d+$/u;

/**
 * Line a finding points at when the package is not found in the lockfile.
 * @hime5 msch.typescript-generation.first-line
 */
const FIRST = 1;

/** An installed old compiler, by its lockfile id and name. */
interface Legacy {
  readonly id: string;
  readonly name: string;
}

/** Recognizes a locked package as an old TypeScript compiler. */
const legacyOf = (id: string): Option.Option<Legacy> => {
  const { name, version } = parseDependencyPath(id);
  const isOldCompiler =
    name === COMPILER &&
    pipe(
      Option.fromNullishOr(version),
      Option.flatMap((found) => Option.fromNullishOr(semver.coerce(found))),
      Option.exists((found) => found.major < CURRENT_MAJOR),
    );
  return pipe(
    Option.fromNullishOr(name),
    Option.filter(() => isOldCompiler || LEGACY_COMPILER_PACKAGE.test(name ?? "")),
    Option.map((found) => ({ id, name: found })),
  );
};

/** Names the locked packages that pull in a package. */
const dependentsOf =
  (nodes: readonly LockedNode[]) =>
  (id: string): readonly string[] =>
    pipe(
      nodes,
      Arr.filter(({ dependencies }) => Arr.contains(dependencies, id)),
      Arr.map((node) => `\`${node.id}\``),
    );

/** Finds the lockfile line that starts a package entry. */
const lineOf =
  (source: string) =>
  (id: string): number =>
    pipe(
      Str.split(source, "\n"),
      Arr.findFirstIndex((line) => Str.replaceAll("'", "")(Str.trim(line)) === `${id}:`),
      Option.match({ onNone: () => FIRST, onSome: (index) => index + FIRST }),
    );

/** Explains which dependency brings in the old compiler and how to get rid of it. */
const messageOf = (legacy: Legacy, dependents: readonly string[]): string =>
  `\`${legacy.id}\` is installed, pulled in by ${Arr.join(dependents, ", ")}. Only TypeScript ${String(CURRENT_MAJOR)} or newer is used: remove the dependency that needs the old compiler, move it to the TypeScript ${String(CURRENT_MAJOR)} API, or bundle or port it. Do not install an old compiler beside TypeScript ${String(CURRENT_MAJOR)}.`;

/**
 * Reports TypeScript compilers older than the current major in the lockfile.
 * @internal
 */
export const checkTypescriptGeneration = Effect.fn("checkTypescriptGeneration")(
  function* checkTypescriptGeneration(root: string) {
    const files = yield* RepositoryFiles;
    const file = files.join(root, LOCKFILE);
    const nodes = yield* lockedGraph(root).pipe(Effect.orElseSucceed(() => Option.none()));
    const read = yield* files.readFile(file);
    const source = Option.getOrElse(read, () => "");
    return pipe(
      Option.getOrElse(nodes, (): readonly LockedNode[] => []),
      Arr.flatMap(({ id }) => Option.toArray(legacyOf(id))),
      Arr.map((legacy): Problem => ({
        file,
        line: lineOf(source)(legacy.id),
        column: FIRST,
        rule: RULE,
        message: messageOf(legacy, dependentsOf(Option.getOrElse(nodes, () => []))(legacy.id)),
      })),
    );
  },
);
