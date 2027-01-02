import { PACKAGE_JSON_FILE } from "@r_masseater/glossary";
import { INSTALLED_LOCK_FILE } from "@r_masseater/msch-vocabulary";
import { workspaceProjects } from "@r_masseater/msch-workspace/workspace";
import { decodePackageJson } from "@r_masseater/pnpm-files/npm";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Config, Effect, Option, String as Str, pipe } from "effect";

type WorkspaceProject = Effect.Success<ReturnType<typeof workspaceProjects>>[number];

/** @hime5 msch.workspace-manifests.variable */
const KEY = "MSCH_WORKSPACE_MANIFESTS";

/** @hime5 msch.workspace-manifests.local-copy */
const LOCAL_COPY = "file:";

/** @hime5 msch.workspace-manifests.no-version */
const NO_VERSION = "";

/** @hime5 msch.workspace-manifests.literal-parts */
const LITERAL_PARTS = 2;

/** @hime5 msch.workspace-manifests.line-end */
const LINE_END = "\n";

/** @hime5 msch.workspace-manifests.concurrency */
const CONCURRENCY = 16;

/** @hime5 msch.workspace-manifests.manifests */
export interface WorkspaceManifests {
  readonly digest: string;
  readonly exclusions: readonly string[];
}

/** @hime5 msch.workspace-manifests.changed */
const CHANGED = `The ${PACKAGE_JSON_FILE} of a workspace changed after this task was planned, so its result would be cached for files that it did not read. Run the task again.`;

const literalOf = (version: string): string => `"version": "${version}"`;

const hasNoVersion = (text: string): boolean =>
  pipe(
    decodePackageJson(text),
    Option.exists(({ version }) => version === NO_VERSION),
  );

const withoutVersion = (text: string, version: string): Option.Option<string> => {
  const parts = Str.split(text, literalOf(version));
  const blanked = Arr.join(parts, literalOf(NO_VERSION));
  return Option.liftPredicate(
    blanked,
    (found) => parts.length === LITERAL_PARTS && hasNoVersion(found),
  );
};

const isInstalled = (locked: string, name: string, version: string): boolean =>
  pipe(
    [version, LOCAL_COPY],
    Arr.some((found) => Str.includes(`${name}@${found}`)(locked)),
  );

const unversionedManifest = Effect.fn(function* unversionedManifest(
  root: string,
  locked: string,
  { directory, packageName, version }: WorkspaceProject,
) {
  const files = yield* RepositoryFiles;
  const path = `${directory}/${PACKAGE_JSON_FILE}`;
  const text = yield* files.readFile(files.join(root, path));
  const named = Option.all({ name: packageName, text, version });
  if (Option.isNone(named) || isInstalled(locked, named.value.name, named.value.version)) {
    return Option.none();
  }
  return pipe(
    withoutVersion(named.value.text, named.value.version),
    Option.map((blanked) => ({
      exclusions: [`!${path}`, `!**/node_modules/${named.value.name}/${PACKAGE_JSON_FILE}`],
      content: `${path}${LINE_END}${blanked}`,
    })),
  );
});

const unversionedManifests = Effect.fn(function* unversionedManifests(root: string) {
  const files = yield* RepositoryFiles;
  const locked = yield* files.readFile(files.join(root, INSTALLED_LOCK_FILE));
  if (Option.isNone(locked)) {
    return [];
  }
  const projects = yield* workspaceProjects(root);
  const found = yield* Effect.forEach(
    projects,
    (project) => unversionedManifest(root, locked.value, project),
    { concurrency: CONCURRENCY },
  );
  return Arr.getSomes(found);
});

/** @internal */
export const workspaceManifests = Effect.fn(function* workspaceManifests(root: string) {
  const files = yield* RepositoryFiles;
  const found = yield* unversionedManifests(root);
  if (!Arr.isReadonlyArrayNonEmpty(found)) {
    return Option.none<WorkspaceManifests>();
  }
  const digests = yield* Effect.forEach(found, ({ content }) => files.hash(content), {
    concurrency: CONCURRENCY,
  });
  const manifests: WorkspaceManifests = {
    digest: yield* files.hash(Arr.join(digests, LINE_END)),
    exclusions: pipe(
      found,
      Arr.flatMap(({ exclusions }) => exclusions),
    ),
  };
  return Option.some(manifests);
});

export const plannedManifests = Effect.fn(function* plannedManifests(root: string) {
  const manifests = yield* workspaceManifests(root);
  const planned = yield* Config.option(Config.String(KEY)).pipe(Effect.orDie);
  const isPlanned = pipe(
    planned,
    Option.match({
      onNone: () => true,
      onSome: (digest) => Option.exists(manifests, (found) => found.digest === digest),
    }),
  );
  if (!isPlanned) {
    return yield* Effect.die(new Error(CHANGED));
  }
  return manifests;
});

export const keyedCommand =
  (manifests: Option.Option<WorkspaceManifests>) =>
  (command: string): string =>
    Option.match(manifests, {
      onNone: () => command,
      onSome: ({ digest }) => `${KEY}=${digest} ${command}`,
    });

export const exclusionsOf = (manifests: Option.Option<WorkspaceManifests>): readonly string[] =>
  pipe(
    Option.toArray(manifests),
    Arr.flatMap(({ exclusions }) => exclusions),
  );
