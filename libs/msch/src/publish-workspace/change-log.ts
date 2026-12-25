import { RUNTIME_SECTIONS } from "@r_masseater/glossary";
import type { optionalPeerNames } from "@r_masseater/kestrion";
import { decodePackageJson } from "@r_masseater/kestrion/npm";
import type { readWorkspaceManifest } from "@r_masseater/kestrion/pnpm";
import { run } from "@r_masseater/node-repo/process";
import {
  Array as Arr,
  Effect,
  FileSystem,
  Option,
  Path,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";

import { workspaceManifest } from "#/workspace/index.ts";

import { textAt } from "./old-files.ts";

type WorkspaceManifest = Option.Option.Value<
  Effect.Success<ReturnType<typeof readWorkspaceManifest>>
>;

type PackageJson = Parameters<typeof optionalPeerNames>[0];

/** @hime5 msch.change-log.workspace-file */
const WORKSPACE_FILE = "pnpm-workspace.yaml";

/** @hime5 msch.change-log.catalog-protocol */
const CATALOG_PROTOCOL = "catalog:";

/** @hime5 msch.change-log.default-catalog */
const DEFAULT_CATALOG = "default";

/** @hime5 msch.change-log.record-separator */
const RECORD = "\u001E";

/** @hime5 msch.change-log.unit-separator */
const UNIT = "\u001F";

/** @hime5 msch.change-log.path-end */
const PATH_END = "\u0000";

/** @hime5 msch.change-log.files-start */
const FILES_START = `${PATH_END}\n`;

/** @hime5 msch.change-log.lookup-concurrency */
const LOOKUP_CONCURRENCY = 4;

/** @hime5 msch.change-log.rest-start */
const REST_START = 1;

/**
 * @hime5 msch.change-log.log-entry
 * @internal
 */
export interface LogEntry {
  readonly message: string;
  readonly files: readonly string[];
}

/**
 * @hime5 msch.change-log.cataloged
 * @internal
 */
export interface Cataloged {
  readonly name: string;
  readonly catalog: string;
}

/**
 * @hime5 msch.change-log.commit
 * @internal
 */
export interface CatalogCommit {
  readonly message: string;
  readonly before: Option.Option<WorkspaceManifest>;
  readonly after: Option.Option<WorkspaceManifest>;
}

/** @hime5 msch.change-log.entries */
type Entries = Readonly<Record<string, string>>;

const git = (args: readonly string[]): ReturnType<typeof run> => run("git", args);

const catalogNameOf = (specifier: string): string => {
  const named = Str.trim(Str.slice(CATALOG_PROTOCOL.length)(specifier));
  if (Str.isEmpty(named)) {
    return DEFAULT_CATALOG;
  }
  return named;
};

/** @internal */
export const catalogedOf = (manifest: PackageJson): readonly Cataloged[] =>
  pipe(
    RUNTIME_SECTIONS,
    Arr.flatMap((section) => Rec.toEntries(manifest[section] ?? {})),
    Arr.filter(([, specifier]) => Str.startsWith(CATALOG_PROTOCOL)(specifier)),
    Arr.map(([name, specifier]): Cataloged => ({ name, catalog: catalogNameOf(specifier) })),
  );

const catalogedIn = (text: string): readonly Cataloged[] =>
  pipe(
    decodePackageJson(text),
    Option.map(catalogedOf),
    Option.getOrElse((): readonly Cataloged[] => []),
  );

const catalogIn = (found: WorkspaceManifest, catalog: string): Option.Option<Entries> => {
  const named = pipe(
    Option.fromNullishOr(found.catalogs),
    Option.flatMapNullishOr((catalogs): Entries | undefined => catalogs[catalog]),
  );
  if (catalog !== DEFAULT_CATALOG) {
    return named;
  }
  return Option.orElse(Option.fromNullishOr(found.catalog), () => named);
};

const entriesOf = (manifest: Option.Option<WorkspaceManifest>, catalog: string): Entries =>
  pipe(
    manifest,
    Option.flatMap((found) => catalogIn(found, catalog)),
    Option.getOrElse((): Entries => ({})),
  );

const entryOf = (
  manifest: Option.Option<WorkspaceManifest>,
  { name, catalog }: Cataloged,
): Option.Option<string> => Rec.get(entriesOf(manifest, catalog), name);

/** @internal */
export const movedIn = (cataloged: readonly Cataloged[], commit: CatalogCommit): boolean =>
  pipe(
    cataloged,
    Arr.some(
      (entry) =>
        Option.getOrUndefined(entryOf(commit.before, entry)) !==
        Option.getOrUndefined(entryOf(commit.after, entry)),
    ),
  );

const manifestAt = Effect.fn(function* manifestAt(commit: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const source = yield* textAt(commit, WORKSPACE_FILE);
  if (Option.isNone(source)) {
    return Option.none<WorkspaceManifest>();
  }
  const root = yield* fileSystem.makeTempDirectoryScoped({ prefix: "msch-catalog-" });
  yield* fileSystem.writeFileString(path.join(root, WORKSPACE_FILE), source.value);
  return yield* workspaceManifest(root);
}, Effect.scoped);

/** @hime5 msch.change-log.logged */
interface Logged {
  readonly commit: string;
  readonly message: string;
}

/** @internal */
export const commitsOn = Effect.fn(function* commitsOn(file: string, since: string, head: string) {
  const format = `--format=${RECORD}%H${UNIT}%B`;
  const log = yield* git(["log", format, `${since}..${head}`, "--", file]);
  return pipe(
    Str.split(log, RECORD),
    Arr.map(Str.trim),
    Arr.filter(Str.isNonEmpty),
    Arr.map((record): Logged => {
      const parts = Str.split(record, UNIT);
      return {
        commit: Str.trim(Arr.headNonEmpty(parts)),
        message: Str.trim(Arr.join(Arr.drop(parts, REST_START), UNIT)),
      };
    }),
  );
});

const catalogCommit = Effect.fn(function* catalogCommit({ commit, message }: Logged) {
  return {
    message,
    before: yield* manifestAt(`${commit}^`),
    after: yield* manifestAt(commit),
  } satisfies CatalogCommit;
});

const filesIn = (text: string): readonly string[] =>
  pipe(
    Arr.drop(Str.split(text, FILES_START), REST_START),
    Arr.join(FILES_START),
    Str.split(PATH_END),
    Arr.filter(Str.isNonEmpty),
  );

/** @internal */
export const entriesIn = (log: string): readonly LogEntry[] =>
  pipe(
    Str.split(log, RECORD),
    Arr.filter(Str.isNonEmpty),
    Arr.map((record) => {
      const parts = Str.split(record, UNIT);
      return {
        message: Str.trim(Arr.headNonEmpty(parts)),
        files: filesIn(Arr.join(Arr.drop(parts, REST_START), UNIT)),
      };
    }),
  );

/** @internal */
export const pathEntries = Effect.fn(function* pathEntries(
  paths: readonly string[],
  since: string,
  head: string,
) {
  const names = ["-z", "--no-renames", "--name-only", `--format=${RECORD}%B${UNIT}`];
  const log = yield* git(["log", ...names, `${since}..${head}`, "--", ...paths]);
  return entriesIn(log);
});

/** @internal */
export const catalogMessages = Effect.fn(function* catalogMessages(
  text: string,
  since: string,
  head: string,
) {
  const cataloged = catalogedIn(text);
  if (Arr.isReadonlyArrayEmpty(cataloged)) {
    return [];
  }
  const logged = yield* commitsOn(WORKSPACE_FILE, since, head);
  const commits = yield* Effect.forEach(logged, catalogCommit, { concurrency: LOOKUP_CONCURRENCY });
  return pipe(
    commits,
    Arr.filter((commit) => movedIn(cataloged, commit)),
    Arr.map(({ message }) => message),
  );
});
