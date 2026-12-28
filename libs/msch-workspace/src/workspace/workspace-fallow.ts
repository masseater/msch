import { Array as Arr, Effect, Option, Record as Rec, Schema, pipe } from "effect";

import { literalSettings } from "./workspace-config-source.ts";
import type { WorkspaceSource } from "./workspace-config-source.ts";
import { prefixed } from "./workspace-patterns.ts";

/** @hime5 msch.workspace-fallow.msch-fallow */
const MSCH_FALLOW: readonly [string, string] = ["msch", "fallow"];

/** @hime5 msch.workspace-fallow.names */
const Names = Schema.String.pipe(Schema.Array, Schema.optional);

/** @hime5 msch.workspace-fallow.ignored-exports */
const IgnoredExports = Schema.Struct({ file: Schema.String, exports: Schema.Array(Schema.String) });

/** @hime5 msch-workspace.fallow.settings */
const WorkspaceFallowSettings = Schema.Struct({
  entry: Names,
  dynamicallyLoaded: Names,
  ignorePatterns: Names,
  ignoreDependencies: Names,
  ignoreExports: IgnoredExports.pipe(Schema.Array, Schema.optional),
  allowImports: Names,
});

type FallowPathKey = Extract<
  keyof typeof WorkspaceFallowSettings.Type,
  "entry" | "dynamicallyLoaded" | "ignorePatterns"
>;

/** @hime5 msch.workspace-fallow.fallow-paths */
const FALLOW_PATHS: readonly FallowPathKey[] = ["entry", "dynamicallyLoaded", "ignorePatterns"];

/** @hime5 msch-workspace.fallow.config-map */
export type WorkspaceFallow = Readonly<Record<string, unknown>>;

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

export const fallowOf = Effect.fn(function* fallowOf(source: WorkspaceSource) {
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
