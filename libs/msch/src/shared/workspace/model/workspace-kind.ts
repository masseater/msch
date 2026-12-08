import { MODULE_TREE, VERTICAL_SLICE_ARCHITECTURE } from "@r_masseater/wism/presets";
import { Boolean as Bool, Effect, Option, Schema, String as Str } from "effect";

import { literalSettings, settingsInvalid, workspaceConfigOf } from "./workspace-config-source.ts";
import type { WorkspaceSource } from "./workspace-config-source.ts";

/** @hime5 msch.workspace-kind.msch-kind Path of the setting that chooses how a workspace is laid out. */
const MSCH_KIND = ["msch", "kind"] as const;

/** @hime5 msch.workspace-kind.apps Directory prefix of app workspaces, which always use vertical slices. */
const APPS = "apps/";

const KindSetting = Schema.Literals([VERTICAL_SLICE_ARCHITECTURE, MODULE_TREE]);

export type WorkspaceKind = typeof KindSetting.Type;

const decodeKind = Schema.decodeUnknownEffect(KindSetting);

export const isApp = (directory: string): boolean => Str.startsWith(APPS)(directory);

export const defaultKind = (directory: string): WorkspaceKind =>
  Bool.match(isApp(directory), {
    onTrue: (): WorkspaceKind => VERTICAL_SLICE_ARCHITECTURE,
    onFalse: (): WorkspaceKind => MODULE_TREE,
  });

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

export const kindOf = Effect.fn("kindOf")(function* kindOf(source: WorkspaceSource) {
  const written = yield* literalSettings({ source, path: MSCH_KIND, decode: decodeKind });
  if (Option.isNone(written)) {
    return defaultKind(source.directory);
  }
  return yield* settledKind(source)(written.value);
});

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
