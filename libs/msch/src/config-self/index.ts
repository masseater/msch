import renovatePreset from "#renovate.json" with { type: "json" };

/**
 * @hime5 msch.self.renovate-preset-settings
 * @internal
 */
export const RENOVATE_PRESET_SETTINGS: Readonly<Record<string, unknown>> = renovatePreset;
