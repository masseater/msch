import { removePeersSuffix } from "@pnpm/deps.path";
import { PACKAGE_JSON_FILE } from "@r_masseater/glossary";
import { reachable } from "@r_masseater/msch-workspace/reachable";
import { depPathsOf, readWantedLockfile } from "@r_masseater/pnpm-files/pnpm";
import {
  Array as Arr,
  Cache,
  Effect,
  Equal,
  FileSystem,
  Option,
  Path,
  Record as Rec,
  pipe,
} from "effect";
import type { Predicate } from "effect";

import type { Bundled } from "./bundled-packages.ts";
import { commitsOn } from "./change-log.ts";
import { blobAt, blobText } from "./old-files.ts";

type WantedLockfile = Option.Option.Value<Effect.Success<ReturnType<typeof readWantedLockfile>>>;

type ResolvedDependencies = NonNullable<Parameters<typeof depPathsOf>[0]>;

/** @hime5 msch.locked-bundles.lock-file */
const LOCK_FILE = "pnpm-lock.yaml";

/** @hime5 msch.locked-bundles.root-importer */
const ROOT_IMPORTER = ".";

/** @hime5 msch.locked-bundles.read-concurrency */
const READ_CONCURRENCY = 4;

/**
 * @hime5 msch.locked-bundles.taken
 * @internal
 */
export interface Taken {
  readonly sources: readonly Pick<Bundled, "file" | "imported">[];
  readonly installs: readonly string[];
}

/** @hime5 msch.locked-bundles.link */
interface Link {
  readonly name: string;
  readonly id: string;
}

/** @hime5 msch.locked-bundles.locked-node */
interface LockedNode {
  readonly id: string;
  readonly links: readonly Link[];
}

const idsOf = (links: readonly Link[]): readonly string[] =>
  pipe(
    links,
    Arr.map(({ id }) => id),
  );

const lineOf = ({ id, links }: LockedNode): string =>
  pipe([id, ...idsOf(links)], Arr.map(removePeersSuffix), Arr.join(" "));

const linkedBy = (node: LockedNode, isFollowed: Predicate.Predicate<string>): LockedNode => ({
  ...node,
  links: pipe(
    node.links,
    Arr.filter(({ name }) => isFollowed(name)),
  ),
});

/** @internal */
export const reachedIn = (
  nodes: readonly LockedNode[],
  { sources, installs }: Taken,
): readonly string[] => {
  const bundled = pipe(
    nodes,
    Arr.map((node) => linkedBy(node, (name) => !Arr.contains(installs, name))),
  );
  const importing = pipe(
    sources,
    Arr.flatMap(({ file, imported }) =>
      pipe(
        bundled,
        Arr.filter(({ id }) => id === file),
        Arr.map((node) => linkedBy(node, (name) => Arr.contains(imported, name))),
      ),
    ),
  );
  const edges = Rec.fromIterableWith(bundled, ({ id, links }) => [id, idsOf(links)]);
  const first = pipe(
    importing,
    Arr.flatMap(({ links }) => idsOf(links)),
  );
  const reached = new Set(reachable(edges, first));
  const taken = pipe(
    bundled,
    Arr.filter(({ id }) => reached.has(id)),
  );
  return pipe([...importing, ...taken], Arr.map(lineOf));
};

const takesIn = ({ sources, installs }: Taken): boolean =>
  pipe(
    sources,
    Arr.flatMap(({ imported }) => imported),
    Arr.difference(installs),
    Arr.isReadonlyArrayNonEmpty,
  );

const linksIn = (sections: readonly (ResolvedDependencies | undefined)[]): readonly Link[] =>
  pipe(
    sections,
    Arr.flatMap((resolved) => Rec.toEntries(resolved ?? {})),
    Arr.flatMap(([name, reference]) =>
      pipe(
        depPathsOf({ [name]: reference }),
        Arr.map((id): Link => ({ name, id })),
      ),
    ),
  );

const manifestOf = (importer: string): string => {
  if (importer === ROOT_IMPORTER) {
    return PACKAGE_JSON_FILE;
  }
  return `${importer}/${PACKAGE_JSON_FILE}`;
};

const nodesOf = ({ importers, packages }: WantedLockfile): readonly LockedNode[] => [
  ...pipe(
    Rec.toEntries(importers),
    Arr.map(([id, { dependencies, devDependencies, optionalDependencies }]): LockedNode => ({
      id: manifestOf(id),
      links: linksIn([dependencies, devDependencies, optionalDependencies]),
    })),
  ),
  ...pipe(
    Rec.toEntries(packages ?? {}),
    Arr.map(([id, { dependencies, optionalDependencies }]): LockedNode => ({
      id,
      links: linksIn([dependencies, optionalDependencies]),
    })),
  ),
];

const graphOf = Effect.fn(function* graphOf(blob: Option.Option<string>) {
  if (Option.isNone(blob)) {
    return [];
  }
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const text = yield* blobText(blob.value);
  const root = yield* fileSystem.makeTempDirectoryScoped({ prefix: "msch-lock-" });
  yield* fileSystem.writeFileString(path.join(root, LOCK_FILE), text);
  const lockfile = yield* readWantedLockfile(root).pipe(Effect.orElseSucceed(() => Option.none()));
  return pipe(
    lockfile,
    Option.map(nodesOf),
    Option.getOrElse((): readonly LockedNode[] => []),
  );
}, Effect.scoped);

/** @internal */
export const lockHistory = Effect.fn(function* lockHistory() {
  const blobs = yield* Cache.make({
    capacity: Number.POSITIVE_INFINITY,
    lookup: (revision: string) => blobAt(revision, LOCK_FILE),
  });
  const graphs = yield* Cache.make({ capacity: Number.POSITIVE_INFINITY, lookup: graphOf });
  const isMoved = Effect.fn(function* isMoved(taken: Taken, before: string, after: string) {
    const old = yield* Cache.get(blobs, before);
    const now = yield* Cache.get(blobs, after);
    if (Equal.equals(old, now)) {
      return false;
    }
    const was = yield* Cache.get(graphs, old);
    const is = yield* Cache.get(graphs, now);
    return Arr.join(reachedIn(was, taken), "\n") !== Arr.join(reachedIn(is, taken), "\n");
  });
  return Effect.fn(function* lockMessages(taken: Taken, since: string, head: string) {
    if (!takesIn(taken) || !(yield* isMoved(taken, since, head))) {
      return [];
    }
    const commits = yield* commitsOn(LOCK_FILE, since, head);
    const moved = yield* Effect.filter(
      commits,
      ({ commit }) => isMoved(taken, `${commit}^`, commit),
      { concurrency: READ_CONCURRENCY },
    );
    return pipe(
      moved,
      Arr.map(({ message }) => message),
    );
  });
});
