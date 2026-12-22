import { checkPeerDependencies } from "@pnpm/deps.inspection.peers-checker";
import { toolFailed } from "@r_masseater/vpa";
import type { checksFailed } from "@r_masseater/vpa";
import { Effect } from "effect";

type ToolError = ReturnType<typeof checksFailed>;

export type PeerIssues = Awaited<ReturnType<typeof checkPeerDependencies>>;

export const lockedPeerIssues = (
  root: string,
  directories: readonly string[],
): Effect.Effect<PeerIssues, ToolError> =>
  Effect.tryPromise({
    try: () =>
      checkPeerDependencies([...directories], { lockfileDir: root, checkWantedLockfileOnly: true }),
    catch: toolFailed("pnpm"),
  });
