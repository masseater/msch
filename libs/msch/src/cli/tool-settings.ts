import { Schema } from "effect";

/** @hime5 msch.tool-settings.usage */
const Usage = Schema.Struct({ endpoint: Schema.String });

/** @hime5 msch.tool-settings.workspace-setting */
const WorkspaceSetting = Schema.optional(Schema.Unknown);

/** @hime5 msch.tool-settings.removed-setting */
const RemovedSetting = Schema.optional(Schema.Unknown);

/**
 * @hime5 msch.tool-settings.settings
 * @internal
 */
export const SettingsSchema = Schema.Struct({
  usage: Schema.optional(Usage),
  oracles: WorkspaceSetting,
  publish: WorkspaceSetting,
  lint: WorkspaceSetting,
  comments: RemovedSetting,
  dependencies: RemovedSetting,
  devDependencies: RemovedSetting,
  fallow: RemovedSetting,
});
