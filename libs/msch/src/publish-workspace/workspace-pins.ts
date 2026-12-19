import type { VersionedPackageJson } from "@r_masseater/node-repo/kestrion";
import { readVersionedPackageJson } from "@r_masseater/node-repo/kestrion/npm";
import { Array as Arr, Effect, Option, Record as Rec, Schema, pipe } from "effect";

import { workspaceProjects } from "#/workspace/index.ts";
import type { WorkspaceProject } from "#/workspace/index.ts";

/** @hime5 msch.workspace-pins.any-workspace-version */
const ANY_WORKSPACE_VERSION = "workspace:*";

/** @hime5 msch.workspace-pins.root */
const ROOT = ".";

/** @hime5 msch.workspace-pins.pins */
const Pins = Schema.Record(Schema.String, Schema.Record(Schema.String, Schema.String));

/** @hime5 msch.workspace-pins.pins-json */
const PinsJson = Schema.fromJsonString(Pins);

/** @hime5 msch.workspace-pins.versions */
type Versions = Readonly<Record<string, string>>;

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
export const workspacePins = Effect.fn("publish.workspacePins")(function* workspacePins(
  directory: string,
  root: string = ROOT,
) {
  const manifest = yield* readVersionedPackageJson(directory);
  const projects = yield* workspaceProjects(root);
  return yield* Schema.encodeEffect(PinsJson)(pinsOf(manifest, versionsOf(projects))).pipe(
    Effect.orDie,
  );
});
