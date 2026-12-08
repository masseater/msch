import { Array as Arr, Effect, Option, Record as Rec, Schema, pipe } from "effect";

import { literalSettings } from "./workspace-config-source.ts";
import type { WorkspaceSource } from "./workspace-config-source.ts";
import { prefixed } from "./workspace-patterns.ts";

/**
 * Path of the fallow settings in a workspace config.
 * @hime5 msch.workspace-fallow.msch-fallow
 */
const MSCH_FALLOW = ["msch", "fallow"] as const;

/**
 * Fallow settings that hold paths, which are placed under the workspace directory.
 * @hime5 msch.workspace-fallow.fallow-paths
 */
const FALLOW_PATHS = ["entry", "dynamicallyLoaded", "ignorePatterns"] as const;

/** Shape of an optional list of names or globs. */
const Names = Schema.String.pipe(Schema.Array, Schema.optional);

/** Shape of the exports of one file that fallow should not report as unused. */
const IgnoredExports = Schema.Struct({ file: Schema.String, exports: Schema.Array(Schema.String) });

/** Shape of the fallow settings a workspace may write. */
const WorkspaceFallowSettings = Schema.Struct({
  entry: Names,
  dynamicallyLoaded: Names,
  ignorePatterns: Names,
  ignoreDependencies: Names,
  ignoreExports: IgnoredExports.pipe(Schema.Array, Schema.optional),
  allowImports: Names,
});

/** The fallow settings of one workspace, placed relative to the repository root. */
export type WorkspaceFallow = Readonly<Record<string, unknown>>;

/** Places a workspace's path settings under its directory. */
const fallowPathsOf = (
  directory: string,
  settings: typeof WorkspaceFallowSettings.Type,
): WorkspaceFallow =>
  pipe(
    FALLOW_PATHS,
    Arr.flatMap((key) =>
      pipe(
        Option.fromUndefinedOr(settings[key]),
        Option.map((patterns) => [key, pipe(patterns, Arr.map(prefixed(directory)))] as const),
        Option.toArray,
      ),
    ),
    Rec.fromEntries,
  );

/** Places a workspace's ignored exports under its directory. */
const fallowExportsOf = (
  directory: string,
  settings: typeof WorkspaceFallowSettings.Type,
): WorkspaceFallow =>
  pipe(
    Option.fromUndefinedOr(settings.ignoreExports),
    Option.match({
      onNone: (): WorkspaceFallow => ({}),
      onSome: (ignored): WorkspaceFallow => ({
        ignoreExports: pipe(
          ignored,
          Arr.map(({ file, exports }) => ({ file: prefixed(directory)(file), exports })),
        ),
      }),
    }),
  );

/** Turns a workspace's ignored dependencies into fallow settings for its directory. */
const fallowDependenciesOf = (
  directory: string,
  settings: typeof WorkspaceFallowSettings.Type,
): WorkspaceFallow =>
  pipe(
    Option.fromUndefinedOr(settings.ignoreDependencies),
    Option.match({
      onNone: (): WorkspaceFallow => ({}),
      onSome: (ignoreDependencies): WorkspaceFallow => ({
        workspaces: { settings: { [directory]: { ignoreDependencies } } },
      }),
    }),
  );

/** Turns a workspace's allowed imports into fallow boundary settings for its directory. */
const fallowBoundariesOf = (
  directory: string,
  settings: typeof WorkspaceFallowSettings.Type,
): WorkspaceFallow =>
  pipe(
    Option.fromUndefinedOr(settings.allowImports),
    Option.match({
      onNone: (): WorkspaceFallow => ({}),
      onSome: (allow): WorkspaceFallow => ({
        boundaries: { rules: [{ from: directory, allow }] },
      }),
    }),
  );

/** Reads a workspace's fallow settings and places them for the root fallow config. */
export const fallowOf = Effect.fn("fallowOf")(function* fallowOf(source: WorkspaceSource) {
  const settings = yield* literalSettings({
    source,
    path: MSCH_FALLOW,
    decode: Schema.decodeUnknownEffect(WorkspaceFallowSettings, { onExcessProperty: "error" }),
  });
  return pipe(
    settings,
    Option.map((found): WorkspaceFallow => ({
      ...fallowPathsOf(source.directory, found),
      ...fallowExportsOf(source.directory, found),
      ...fallowDependenciesOf(source.directory, found),
      ...fallowBoundariesOf(source.directory, found),
    })),
    Option.toArray,
  );
});
