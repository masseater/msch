import { Schema } from "effect";

import { CommentSettings } from "#/ban-comments/index.ts";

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
  comments: Schema.optional(CommentSettings),
  oracles: WorkspaceSetting,
  fallow: WorkspaceSetting,
  publish: WorkspaceSetting,
  lint: WorkspaceSetting,
  devDependencies: WorkspaceSetting,
  dependencies: WorkspaceSetting,
});
