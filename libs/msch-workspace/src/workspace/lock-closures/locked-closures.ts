import { NODE_MODULES_DIRECTORY, PACKAGE_JSON_FILE } from "@r_masseater/glossary";
import type { DEPENDENCY_SECTIONS } from "@r_masseater/glossary";
import { SPECIFIER_PROTOCOL } from "@r_masseater/msch-vocabulary";
import { depPathsOf } from "@r_masseater/pnpm-files/pnpm";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import {
  Array as Arr,
  Effect,
  HashSet,
  Option,
  Order,
  Record as Rec,
  Schema,
  String as Str,
  pipe,
} from "effect";

import { reachable } from "#/reachable/index.ts";

import { installedLockfile } from "./installed-lockfile.ts";
import type { InstalledLockfile } from "./installed-lockfile.ts";
import { linkedPaths } from "./locked-links.ts";

type ResolvedDependencies = NonNullable<Parameters<typeof depPathsOf>[0]>;

type Importers = InstalledLockfile["importers"];

type Project = Importers[keyof Importers];

/** @hime5 msch.locked-closures.importer */
type Importer = readonly [id: string, project: Project];

/** @hime5 msch.locked-closures.linked */
const LINKED = "linked:";

/** @hime5 msch.locked-closures.root-importer */
const ROOT_IMPORTER = ".";

/** @hime5 msch.locked-closures.line */
const LINE = "\n";

/** @hime5 msch.locked-closures.exists-concurrency */
const EXISTS_CONCURRENCY = 16;

type Section = Extract<keyof Project, (typeof DEPENDENCY_SECTIONS)[number]>;

/** @hime5 msch.locked-closures.sections */
type Sections = { readonly [Name in Section]?: Project[Name] | undefined };

/** @hime5 msch.locked-closures.locked-node */
interface LockedNode {
  readonly id: string;
  readonly next: readonly string[];
  readonly text: string;
}

/** @hime5 msch.closure.manifest-map */
export interface LockedClosures {
  readonly isComplete: boolean;
  readonly texts: Readonly<Record<string, string>>;
}

const encodeJson = Schema.encodeUnknownOption(Schema.fromJsonString(Schema.Unknown));

const byId = Order.mapInput(Order.String, ({ id }: LockedNode) => id);

const textOf = (id: string, contents: object): string =>
  Option.getOrElse(encodeJson([id, contents]), () => id);

const resolvedIn = ({
  dependencies,
  optionalDependencies,
  devDependencies,
}: Sections): readonly (ResolvedDependencies | undefined)[] => [
  dependencies,
  optionalDependencies,
  devDependencies,
];

const packagesAmong = (sections: Sections): readonly string[] =>
  pipe(resolvedIn(sections), Arr.flatMap(depPathsOf));

const packageNodes = (packages: InstalledLockfile["packages"]): readonly LockedNode[] =>
  pipe(
    Rec.toEntries(packages ?? {}),
    Arr.map(([id, { dependencies, optionalDependencies, resolution }]): LockedNode => ({
      id,
      next: packagesAmong({ dependencies, optionalDependencies }),
      text: textOf(id, { resolution, dependencies, optionalDependencies }),
    })),
  );

const importerNodes = Effect.fn(function* importerNodes(root: string, [id, project]: Importer) {
  const files = yield* RepositoryFiles;
  const linkedTo = (path: string): string => {
    const directory = files.relative(root, files.join(root, id, path));
    if (Str.isEmpty(directory)) {
      return `${LINKED}${ROOT_IMPORTER}`;
    }
    return `${LINKED}${directory}`;
  };
  const nodeOf = (kind: string, sections: Sections): LockedNode => ({
    id: `${kind}${id}`,
    next: [
      ...packagesAmong(sections),
      ...pipe(linkedPaths(resolvedIn(sections)), Arr.map(linkedTo)),
    ],
    text: textOf(`${kind}${id}`, sections),
  });
  const { dependencies, optionalDependencies, devDependencies } = project;
  return [
    nodeOf(SPECIFIER_PROTOCOL.workspace, { dependencies, optionalDependencies, devDependencies }),
    nodeOf(LINKED, { dependencies, optionalDependencies }),
  ];
});

const isMissing = Effect.fn(function* isMissing(
  root: string,
  [id, { dependencies, devDependencies }]: Importer,
) {
  const files = yield* RepositoryFiles;
  const installed = pipe(
    Rec.keys({ ...dependencies, ...devDependencies }),
    Arr.map((name) => files.join(NODE_MODULES_DIRECTORY, name)),
  );
  const found = yield* Effect.forEach(
    [PACKAGE_JSON_FILE, ...installed],
    (file) => files.exists(files.join(root, id, file)),
    { concurrency: EXISTS_CONCURRENCY },
  );
  return !pipe(found, Arr.every(Boolean));
});

const closureAmong = (nodes: readonly LockedNode[], missing: readonly Importer[]) => {
  const ordered = Arr.sort(nodes, byId);
  const edges = Rec.fromIterableWith(nodes, ({ id, next }) => [id, next]);
  const absent = pipe(
    missing,
    Arr.flatMap(([id]) => [`${SPECIFIER_PROTOCOL.workspace}${id}`, `${LINKED}${id}`]),
    HashSet.fromIterable,
  );
  return (id: string): Option.Option<string> => {
    const reached = HashSet.fromIterable(
      reachable(edges, [`${SPECIFIER_PROTOCOL.workspace}${id}`]),
    );
    const isWhole = pipe(reached, HashSet.intersection(absent), HashSet.isEmpty);
    const lines = pipe(
      ordered,
      Arr.filter((node) => HashSet.has(reached, node.id)),
      Arr.map(({ text }) => text),
    );
    return pipe(
      Option.some(Arr.join(lines, LINE)),
      Option.filter(() => isWhole),
    );
  };
};

const closuresIn = Effect.fn(function* closuresIn(
  root: string,
  { importers, packages }: InstalledLockfile,
) {
  const projects: readonly Importer[] = Rec.toEntries(importers);
  const linked = yield* Effect.forEach(projects, (project) => importerNodes(root, project), {
    concurrency: 1,
  });
  const missing = yield* Effect.filter(projects, (project) => isMissing(root, project), {
    concurrency: EXISTS_CONCURRENCY,
  });
  const closureOf = closureAmong([...packageNodes(packages), ...Arr.flatten(linked)], missing);
  const closures = Rec.fromIterableWith(projects, ([id]) => [id, closureOf(id)]);
  return {
    isComplete: !Arr.isReadonlyArrayNonEmpty(missing),
    texts: Rec.getSomes(closures),
  } satisfies LockedClosures;
});

export const lockedClosures = Effect.fn(function* lockedClosures(root: string) {
  const lockfile = yield* installedLockfile(root);
  return yield* Option.match(lockfile, {
    onNone: () => Effect.succeedNone,
    onSome: (installed) => closuresIn(root, installed).pipe(Effect.asSome),
  });
});
