import { Array as Arr, Effect, pipe } from "effect";

import { problemInFile } from "#/shared/lib/problem.ts";
import type { Problem, RuleName } from "#/shared/lib/problem.ts";
import type { RepositoryFiles } from "#/shared/lib/repository-files.ts";

import type { StepFailed } from "./step.ts";
import { investigateViewpoint } from "./swarm.ts";
import type { AgentCheckSetup } from "./swarm.ts";
import { VIEWPOINTS } from "./viewpoints.ts";

/** @internal */
export interface AgentCheck {
  readonly id: RuleName;
  readonly run: (
    setup: AgentCheckSetup,
  ) => Effect.Effect<readonly Problem[], StepFailed, RepositoryFiles>;
}

/** @internal */
export const AGENT_CHECKS: readonly AgentCheck[] = pipe(
  VIEWPOINTS,
  Arr.map((viewpoint): AgentCheck => ({ id: viewpoint.id, run: investigateViewpoint(viewpoint) })),
);

const FAILED: RuleName = "agent-check-failed";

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
