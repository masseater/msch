import { PNPM_WORKSPACE_FILE } from "@r_masseater/glossary";
import { workspaceProjects } from "@r_masseater/msch-workspace/workspace";
import { readVersionedPackageJson } from "@r_masseater/pnpm-files/npm";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Record as Rec, Schema, pipe } from "effect";

import type { VersionedPackageJson } from "./manifest.ts";

type WorkspaceProject = Effect.Success<ReturnType<typeof workspaceProjects>>[number];

/** @hime5 msch.workspace-pins.any-workspace-version */
const ANY_WORKSPACE_VERSION = "workspace:*";

/** @hime5 msch.workspace-pins.pins */
const Pins = Schema.Record(Schema.String, Schema.Record(Schema.String, Schema.String));

/** @hime5 msch.workspace-pins.pins-json */
const PinsJson = Schema.fromJsonString(Pins);

/** @hime5 msch.workspace-pins.versions */
type Versions = Readonly<Record<string, string>>;

const nearestWorkspaceRoot = (directory: string): Effect.Effect<string, never, RepositoryFiles> =>
  Effect.gen(function* findWorkspaceRoot() {
    const files = yield* RepositoryFiles;
    if (yield* files.exists(files.join(directory, PNPM_WORKSPACE_FILE))) {
      return directory;
    }
    const parent = files.dirname(directory);
    if (parent === directory) {
      return directory;
    }
    return yield* nearestWorkspaceRoot(parent);
  });

const versionsOf = (projects: readonly WorkspaceProject[]): Versions =>
  pipe(
    projects,
    Arr.map(({ packageName, version }) => Option.all([packageName, version])),
    Arr.getSomes,
    Rec.fromEntries,
  );

const pinnedIn =
  (versions: Versions) =>
  (held: Readonly<Record<string, string>>): Readonly<Record<string, string>> =>
    pipe(
      held,
      Rec.filter((specifier) => specifier === ANY_WORKSPACE_VERSION),
      Rec.map((_specifier, name) => Rec.get(versions, name)),
      Rec.getSomes,
    );

const pinsOf = (manifest: VersionedPackageJson, versions: Versions): typeof Pins.Type =>
  pipe(
    {
      dependencies: Option.fromUndefinedOr(manifest.dependencies),
      peerDependencies: Option.fromUndefinedOr(manifest.peerDependencies),
    },
    Rec.getSomes,
    Rec.map(pinnedIn(versions)),
  );

/** @internal */
export const workspacePins = Effect.fn(function* workspacePins(directory: string) {
  const files = yield* RepositoryFiles;
  const root = yield* nearestWorkspaceRoot(files.resolve(directory));
  const manifest = yield* readVersionedPackageJson(directory);
  const projects = yield* workspaceProjects(root);
  return yield* Schema.encodeEffect(PinsJson)(pinsOf(manifest, versionsOf(projects))).pipe(
    Effect.orDie,
  );
});
