import { problemInFile } from "@r_masseater/repo-kit/problem";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import type { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, pipe } from "effect";

import type { StepFailed } from "./step.ts";
import { investigateViewpoint } from "./swarm.ts";
import type { AgentCheckSetup } from "./swarm.ts";
import { VIEWPOINTS } from "./viewpoints.ts";

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/**
 * @hime5 msch.agent-checks.agent-check
 * @internal
 */
export interface AgentCheck {
  readonly id: RuleName;
  readonly run: (
    setup: AgentCheckSetup,
  ) => Effect.Effect<readonly Problem[], StepFailed, RepositoryFiles>;
}

/**
 * @hime5 msch.agent-checks.default-checks
 * @internal
 */
export const AGENT_CHECKS: readonly AgentCheck[] = pipe(
  VIEWPOINTS,
  Arr.map((viewpoint): AgentCheck => ({ id: viewpoint.id, run: investigateViewpoint(viewpoint) })),
);

/**
 * @hime5 msch.agent-checks.failed-rule
 * @internal
 */
export const FAILED: RuleName = "agent-check-failed";

/** @internal */
export const runAgentCheck =
  (setup: AgentCheckSetup) =>
  (check: AgentCheck): Effect.Effect<readonly Problem[], never, RepositoryFiles> =>
    check
      .run(setup)
      .pipe(
        Effect.catchTag("StepFailed", (failure) =>
          Effect.succeed([
            problemInFile(FAILED)(
              setup.root,
              `${check.id} stopped: ${failure.message}. Run again to resume from the last finished step.`,
            ),
          ]),
        ),
      );
