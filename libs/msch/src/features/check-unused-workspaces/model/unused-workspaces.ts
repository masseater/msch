import { PACKAGE_JSON_FILE } from "@r_masseater/node-repo/kestrion";
import { isInside } from "@r_masseater/path-kit";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Predicate, String as Str, pipe } from "effect";

import { readManifest } from "#/shared/package/index.ts";
import {
  cratesIn,
  deployEntries,
  keyName,
  nestedValues,
  owningWorkspace,
  RUN_TASKS,
  runTasksIn,
  stringsIn,
  workspaceConfigOf,
  workspaceDirectories,
  workspaceLinks,
} from "#/shared/workspace/index.ts";
import type { WorkspaceLink } from "#/shared/workspace/index.ts";

/**
 * Rule that flags workspaces nothing uses, which only cost maintenance.
 * @hime5 msch.unused-workspaces.rule
 */
const RULE: RuleName = "unused-workspace";

/**
 * Manifest that marks a Rust workspace at the root.
 * @hime5 msch.unused-workspaces.cargo-file
 */
const CARGO_FILE = "Cargo.toml";

/**
 * Directory of the root package relative to the repository.
 * @hime5 msch.unused-workspaces.root-directory
 */
const ROOT_DIRECTORY = "";

/**
 * Separates the workspace from the task name in a task reference.
 * @hime5 msch.unused-workspaces.task-separator
 */
const TASK_SEPARATOR = "#";

/**
 * Offset where a task reference begins.
 * @hime5 msch.unused-workspaces.start
 */
const START = 0;

/**
 * Line of a finding that concerns a whole manifest.
 * @hime5 msch.unused-workspaces.first
 */
const FIRST = 1;

/**
 * How many workspaces are read at once.
 * @hime5 msch.unused-workspaces.read-concurrency
 */
const READ_CONCURRENCY = 8;

/**
 * Prefix of tasks that ship a release, which makes a workspace used.
 * @hime5 msch.unused-workspaces.release-prefix
 */
const RELEASE_PREFIX = "release:";

/**
 * Rust target kinds that other crates link against.
 * @hime5 msch.unused-workspaces.library-kinds
 */
const LIBRARY_KINDS: readonly string[] = ["lib", "rlib", "proc-macro"];

/**
 * Rust target kinds that are run or loaded on their own.
 * @hime5 msch.unused-workspaces.program-kinds
 */
const PROGRAM_KINDS: readonly string[] = ["bin", "cdylib", "staticlib", "dylib"];

/** A workspace with whether it is a library and whether something runs it directly. */
interface Member {
  readonly directory: string;
  readonly name: Option.Option<string>;
  readonly library: boolean;
  readonly entry: boolean;
}

/** Tells whether another workspace depends on a workspace. */
const isDependedOn =
  (links: readonly WorkspaceLink[]) =>
  ({ directory }: Member): boolean =>
    pipe(
      links,
      Arr.some(({ from, to }) => to === directory && from !== directory),
    );

/** Tells whether a target kind is one of the given kinds. */
const isKind =
  (kinds: readonly string[]) =>
  (kind: string): boolean =>
    Arr.contains(kinds, kind);

/** Tells whether a crate is only a library, which needs another crate to use it. */
const isLibraryCrate = ({ kinds }: { readonly kinds: readonly string[] }): boolean =>
  pipe(kinds, Arr.some(isKind(LIBRARY_KINDS))) && !pipe(kinds, Arr.some(isKind(PROGRAM_KINDS)));

/** Which workspaces are Rust libraries and which link each other through cargo. */
interface CargoFacts {
  readonly libraries: readonly string[];
  readonly links: readonly WorkspaceLink[];
}

/**
 * Cargo facts of a repository without Rust.
 * @hime5 msch.unused-workspaces.no-cargo
 */
const NO_CARGO: CargoFacts = { libraries: [], links: [] };

/** Reads which workspaces are Rust libraries and how crates depend on each other. */
const cargoFacts = Effect.fn("cargoFacts")(function* cargoFacts(
  root: string,
  directories: readonly string[],
) {
  const files = yield* RepositoryFiles;
  const cargo = yield* files.exists(files.join(root, CARGO_FILE));
  if (!cargo) {
    return NO_CARGO;
  }
  const crates = yield* cratesIn(root);
  const ownerOf = (path: string): Option.Option<string> =>
    owningWorkspace(directories)(files.relative(root, path));
  const linksOf = (manifest: string, paths: readonly string[]): readonly WorkspaceLink[] => {
    const owner = ownerOf(files.dirname(manifest));
    const linkTo = (path: string): Option.Option<WorkspaceLink> =>
      Option.zipWith(owner, ownerOf(path), (from, to) => ({ from, to }));
    return pipe(
      paths,
      Arr.flatMap((path) => Option.toArray(linkTo(path))),
    );
  };
  return {
    libraries: pipe(
      crates,
      Arr.filter(isLibraryCrate),
      Arr.flatMap(({ manifest }) => Option.toArray(ownerOf(files.dirname(manifest)))),
    ),
    links: pipe(
      crates,
      Arr.flatMap(({ manifest, pathDependencies }) => linksOf(manifest, pathDependencies)),
    ),
  };
});

/** Reads the workspace a task reference points at. */
const workspaceOfTask = (text: string): Option.Option<string> =>
  pipe(
    Str.indexOf(TASK_SEPARATOR)(text),
    Option.map((at) => Str.slice(START, at)(text)),
    Option.filter(Str.isNonEmpty),
  );

/** Lists the workspaces a workspace's tasks run tasks of. */
const taskTargets = Effect.fn("taskTargets")(function* taskTargets(
  root: string,
  directory: string,
) {
  const config = yield* workspaceConfigOf(root, directory);
  return pipe(
    config,
    Option.map(({ program }) =>
      pipe(
        nestedValues(RUN_TASKS)(program),
        Arr.flatMap(stringsIn),
        Arr.flatMap(({ text }) => Option.toArray(workspaceOfTask(text))),
      ),
    ),
    Option.getOrElse((): readonly string[] => []),
  );
});

/** Tells whether a workspace defines a release task. */
const shipsRelease = Effect.fn("shipsRelease")(function* shipsRelease(
  root: string,
  directory: string,
) {
  const config = yield* workspaceConfigOf(root, directory);
  return Option.exists(config, ({ program }) =>
    pipe(
      runTasksIn(program),
      Arr.some(({ key }) => Str.startsWith(RELEASE_PREFIX)(keyName(key))),
    ),
  );
});

/**
 * One workspace to describe, with the Rust libraries and deploy entries known for the repository.
 */
interface MemberRequest {
  readonly root: string;
  readonly directory: string;
  readonly crateLibraries: readonly string[];
  readonly deployed: readonly string[];
}

/** Describes a workspace as a library or something run directly. */
const memberOf = Effect.fn("memberOf")(function* memberOf(request: MemberRequest) {
  const { root, directory, crateLibraries, deployed } = request;
  const files = yield* RepositoryFiles;
  const read = yield* readManifest(files.join(root, directory));
  const released = yield* shipsRelease(root, directory);
  return pipe(
    read,
    Option.map((manifest): Member => ({
      directory,
      name: Option.fromUndefinedOr(manifest.name),
      library:
        Predicate.isNotUndefined(manifest.exports) ||
        Predicate.isNotUndefined(manifest.main) ||
        Arr.contains(crateLibraries, directory),
      entry:
        manifest.private !== true ||
        Predicate.isNotUndefined(manifest.bin) ||
        released ||
        pipe(deployed, Arr.some(isInside(directory))),
    })),
  );
});

/** Turns a task reference into a dependency on the named workspace. */
const linksTo =
  (members: readonly Member[], from: string) =>
  (name: string): readonly WorkspaceLink[] =>
    pipe(
      members,
      Arr.filter((member) => Option.contains(member.name, name)),
      Arr.map(({ directory }): WorkspaceLink => ({ from, to: directory })),
    );

/** Lists the dependencies that tasks create between workspaces. */
const taskLinks = Effect.fn("taskLinks")(function* taskLinks(
  root: string,
  members: readonly Member[],
) {
  const sources = [
    ROOT_DIRECTORY,
    ...pipe(
      members,
      Arr.map(({ directory }) => directory),
    ),
  ];
  const found = yield* Effect.forEach(
    sources,
    (from) => {
      const toLinks = Arr.flatMap(linksTo(members, from));
      return taskTargets(root, from).pipe(Effect.map(toLinks));
    },
    { concurrency: READ_CONCURRENCY },
  );
  return Arr.flatten(found);
});

/**
 * Reports library workspaces that nothing depends on, deploys or runs.
 * @internal
 */
export const checkUnusedWorkspaces = Effect.fn("checkUnusedWorkspaces")(
  function* checkUnusedWorkspaces(root: string) {
    const files = yield* RepositoryFiles;
    const directories = yield* workspaceDirectories(root);
    const [cargo, deployed, lockedLinks] = yield* Effect.all(
      [cargoFacts(root, directories), deployEntries(root), workspaceLinks(root)],
      { concurrency: "unbounded" },
    );
    const found = yield* Effect.forEach(
      directories,
      (directory) => memberOf({ root, directory, crateLibraries: cargo.libraries, deployed }),
      { concurrency: READ_CONCURRENCY },
    );
    const members = Arr.getSomes(found);
    const tasks = yield* taskLinks(root, members);
    const links = [...lockedLinks, ...cargo.links, ...tasks];
    return pipe(
      members,
      Arr.filter(({ library, entry }) => library && !entry),
      Arr.filter((member) => !isDependedOn(links)(member)),
      Arr.map(({ directory }): Problem => ({
        file: files.join(root, directory, PACKAGE_JSON_FILE),
        line: FIRST,
        column: FIRST,
        rule: RULE,
        message: `${directory} is a private library, and no other workspace depends on it through package.json, a Cargo path dependency or a task. Delete it, or depend on it from the code that uses it.`,
      })),
    );
  },
);
