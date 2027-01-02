import { REGISTRY_FLAGS } from "#/publish-workspace/read-registry/index.ts";

/** @hime5 msch.publish-flags.publish-base-flags */
const PUBLISH_BASE_FLAGS = ["--provenance", "--access", "public"] as const;

/**
 * @internal
 */
export const PUBLISH_FLAGS = [...PUBLISH_BASE_FLAGS, ...REGISTRY_FLAGS] as const;
