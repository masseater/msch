import { MODULE_TREE, VERTICAL_SLICE_ARCHITECTURE } from "@r_masseater/wism/presets";
import { Boolean as Bool, Effect, Option, Schema, String as Str } from "effect";

import { literalSettings, settingsInvalid, workspaceConfigOf } from "./workspace-config-source.ts";
import type { WorkspaceSource } from "./workspace-config-source.ts";

/**
 * Path of the setting that chooses how a workspace is laid out.
 * @hime5 msch.workspace-kind.msch-kind
 */
const MSCH_KIND = ["msch", "kind"] as const;

/**
 * Directory prefix of app workspaces, which always use vertical slices.
 * @hime5 msch.workspace-kind.apps
 */
const APPS = "apps/";

/** Layouts a workspace may choose: vertical slices or a module tree. */
const KindSetting = Schema.Literals([VERTICAL_SLICE_ARCHITECTURE, MODULE_TREE]);

/** How a workspace lays out its source. */
export type WorkspaceKind = typeof KindSetting.Type;

/** Reads a layout setting. */
const decodeKind = Schema.decodeUnknownEffect(KindSetting);

/** Tells whether a workspace is an app. */
export const isApp = (directory: string): boolean => Str.startsWith(APPS)(directory);

/**
 * Layout a workspace uses when it chooses none: vertical slices for apps, a module tree otherwise.
 */
export const defaultKind = (directory: string): WorkspaceKind =>
  Bool.match(isApp(directory), {
    onTrue: (): WorkspaceKind => VERTICAL_SLICE_ARCHITECTURE,
    onFalse: (): WorkspaceKind => MODULE_TREE,
  });

/** Accepts a chosen layout, refusing a module tree for an app. */
const settledKind =
  (source: WorkspaceSource) =>
  (
    written: WorkspaceKind,
  ): Effect.Effect<WorkspaceKind, ReturnType<ReturnType<typeof settingsInvalid>>> => {
    if (isApp(source.directory)) {
      return Effect.fail(
        settingsInvalid(source.file)(
          `msch.kind is not allowed in apps/*: every app uses ${VERTICAL_SLICE_ARCHITECTURE}. Remove msch.kind.`,
        ),
      );
    }
    if (written === MODULE_TREE) {
      return Effect.fail(
        settingsInvalid(source.file)(
          `msch.kind ${MODULE_TREE} is the default outside apps/*. Remove it, or write ${VERTICAL_SLICE_ARCHITECTURE} to raise this workspace to vertical slices.`,
        ),
      );
    }
    return Effect.succeed(written);
  };

/** Reads the layout a workspace chooses, or its default. */
export const kindOf = Effect.fn("kindOf")(function* kindOf(source: WorkspaceSource) {
  const written = yield* literalSettings({ source, path: MSCH_KIND, decode: decodeKind });
  if (Option.isNone(written)) {
    return defaultKind(source.directory);
  }
  return yield* settledKind(source)(written.value);
});

/** Finds the layout of a workspace from its Vite config. */
export const workspaceKind = Effect.fn("workspaceKind")(function* workspaceKind(
  root: string,
  directory: string,
) {
  const config = yield* workspaceConfigOf(root, directory);
  if (Option.isNone(config)) {
    return defaultKind(directory);
  }
  return yield* kindOf({ file: config.value.file, directory, program: config.value.program });
});
