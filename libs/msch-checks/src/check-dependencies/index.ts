import { SettingsSchema } from "./settings.ts";

export { listDependencies } from "./declared-dependencies.ts";
export { checkDependencies } from "./dependency-rules.ts";
export { withRemotionVideos } from "./remotion-videos.ts";
export { withRetiredPackages } from "./retired-packages.ts";

export const dependencySettingsSchema = (): typeof SettingsSchema => SettingsSchema;
