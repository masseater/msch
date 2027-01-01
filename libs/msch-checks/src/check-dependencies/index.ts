import { SettingsSchema } from "./settings.ts";

export { listDependencies, workspaceOf } from "./declared-dependencies.ts";
export { bannedDependencies, checkDependencies } from "./dependency-rules.ts";
export { ownPeers, withOwnPeers } from "./own-peers.ts";
export { withRemotionVideos } from "./remotion-videos.ts";

export const dependencySettingsSchema = (): typeof SettingsSchema => SettingsSchema;
