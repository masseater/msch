import { commentSettingsSchema } from "@r_masseater/msch-checks/ban-comments";
import { Schema } from "effect";

/** @hime5 msch.tool-settings.usage */
const Usage = Schema.Struct({ endpoint: Schema.String });

/** @hime5 msch.tool-settings.workspace-setting */
const WorkspaceSetting = Schema.optional(Schema.Unknown);

/**
 * @hime5 msch.tool-settings.settings
 * @internal
 */
export const SettingsSchema = Schema.Struct({
  usage: Schema.optional(Usage),
  workspaceGroups: Schema.String.pipe(Schema.Array, Schema.optional),
  comments: Schema.optional(commentSettingsSchema()),
  oracles: WorkspaceSetting,
  fallow: WorkspaceSetting,
  publish: WorkspaceSetting,
  lint: WorkspaceSetting,
  devDependencies: WorkspaceSetting,
  dependencies: WorkspaceSetting,
});
